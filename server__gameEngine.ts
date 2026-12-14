import { WebSocket } from 'ws';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ArenaId,
  ClientInputPacket,
  ClientMessage,
  CrateState,
  GameFxEvent,
  getArenaById,
  isValidArenaId,
  KillFeedEntry,
  PowerupKind,
  ProjectileState,
  PublicRoomSummary,
  RoomPhase,
  RoomSnapshot,
  SHIP_PALETTE,
  SHIP_RADIUS,
  ServerMessage,
  ShipState,
} from './src__shared__gameTypes.ts';

const TICK_HZ = 30;
const TICK_MS = 1000 / TICK_HZ;
const MATCH_DURATION_SEC = 180;
const COUNTDOWN_SEC = 3;
const MAX_PLAYERS = 6;
const RESPAWN_DELAY = 2.4;
const SHIELD_DURATION = 2.0;

const BOT_NAMES = [
  'Capt. Vane',
  'Admiral Pike',
  'Corsair Nyx',
  'Brigadier Sol',
  'Quartermaster Fenn',
  'Helmsman Kael',
];

interface PlayerInputState {
  moveX: number;
  moveY: number;
  aimAngle: number;
  fire: boolean;
  dash: boolean;
  fireQueued: boolean;
  dashQueued: boolean;
  lastSeq: number;
}

interface InternalShip extends ShipState {
  fireCooldown: number;
  dashHitTargets: Set<string>;
  lastAttackerId: string | null;
  lastAttackerTime: number;
  input: PlayerInputState;
  aiThinkTimer: number;
  aiStrafeSign: number;
}

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomId: string | null;
  name: string;
  pingMs: number;
}

interface GameRoom {
  roomId: string;
  arenaId: ArenaId;
  isPublic: boolean;
  hostId: string;
  phase: RoomPhase;
  countdownTimer: number;
  matchTimer: number;
  targetKills: number;
  stormRadius: number;
  winnerId: string | null;
  winnerName: string | null;
  ships: Map<string, InternalShip>;
  projectiles: ProjectileState[];
  crates: CrateState[];
  killFeed: KillFeedEntry[];
  pendingFx: GameFxEvent[];
  crateSpawnTimer: number;
  nextProjectileId: number;
  nextCrateId: number;
  nextKillId: number;
  emptySince: number | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current: number, target: number, t: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * t);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9 _.-]/g, '').trim().slice(0, 16);
  return cleaned || `Skipper-${Math.floor(100 + Math.random() * 900)}`;
}

export class GameServerEngine {
  private clients = new Map<string, ConnectedClient>();
  private rooms = new Map<string, GameRoom>();
  private clientCounter = 1;
  private botCounter = 1;
  private tickInterval: NodeJS.Timeout | null = null;
  private lastTickTime = Date.now();

  public start(): void {
    if (this.tickInterval) return;
    this.lastTickTime = Date.now();
    this.tickInterval = setInterval(() => {
      const now = Date.now();
      const rawDt = (now - this.lastTickTime) / 1000;
      this.lastTickTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      this.stepAllRooms(dt, now);
    }, TICK_MS);
  }

  public stop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  public handleConnection(ws: WebSocket): void {
    const id = `p-${this.clientCounter++}`;
    const client: ConnectedClient = {
      id,
      ws,
      roomId: null,
      name: `Skipper-${id}`,
      pingMs: 0,
    };
    this.clients.set(id, client);

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as ClientMessage;
        this.handleClientMessage(client, msg);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      this.removeClientFromRoom(client);
      this.clients.delete(id);
    });
  }

  public getPublicRooms(): PublicRoomSummary[] {
    const summaries: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue;
      let humanCount = 0;
      let botCount = 0;
      for (const ship of room.ships.values()) {
        if (ship.isBot) botCount++;
        else humanCount++;
      }
      if (humanCount === 0) continue;
      const host = room.ships.get(room.hostId);
      summaries.push({
        roomId: room.roomId,
        arenaId: room.arenaId,
        hostName: host?.name ?? 'Unknown',
        humanCount,
        botCount,
        maxPlayers: MAX_PLAYERS,
        phase: room.phase,
      });
    }
    return summaries;
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private handleClientMessage(client: ConnectedClient, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping': {
        this.send(client.ws, {
          type: 'pong',
          clientTime: msg.clientTime,
          serverTime: Date.now(),
        });
        return;
      }
      case 'join': {
        this.joinOrCreateRoom(client, msg);
        return;
      }
      case 'leave': {
        this.removeClientFromRoom(client);
        return;
      }
      case 'set_ready': {
        const room = this.getClientRoom(client);
        if (!room) return;
        const ship = room.ships.get(client.id);
        if (ship) ship.ready = msg.ready;
        return;
      }
      case 'start_match': {
        const room = this.getClientRoom(client);
        if (!room || room.hostId !== client.id) return;
        if (room.phase === 'LOBBY' || room.phase === 'MATCH_OVER') {
          this.startCountdown(room);
        }
        return;
      }
      case 'rematch': {
        const room = this.getClientRoom(client);
        if (!room) return;
        if (room.phase === 'MATCH_OVER') {
          this.startCountdown(room);
        }
        return;
      }
      case 'add_bot': {
        const room = this.getClientRoom(client);
        if (!room || room.hostId !== client.id) return;
        if (room.ships.size >= MAX_PLAYERS) return;
        this.addBotToRoom(room);
        return;
      }
      case 'remove_bot': {
        const room = this.getClientRoom(client);
        if (!room || room.hostId !== client.id) return;
        for (const [sid, ship] of room.ships.entries()) {
          if (ship.isBot) {
            room.ships.delete(sid);
            break;
          }
        }
        return;
      }
      case 'update_settings': {
        const room = this.getClientRoom(client);
        if (!room || room.hostId !== client.id) return;
        if (typeof msg.targetKills === 'number') {
          room.targetKills = clamp(Math.round(msg.targetKills), 3, 15);
        }
        if (typeof msg.isPublic === 'boolean') {
          room.isPublic = msg.isPublic;
        }
        if (
          isValidArenaId(msg.arenaId) &&
          msg.arenaId !== room.arenaId &&
          (room.phase === 'LOBBY' || room.phase === 'MATCH_OVER')
        ) {
          room.arenaId = msg.arenaId;
          const arena = getArenaById(room.arenaId);
          let idx = 0;
          for (const s of room.ships.values()) {
            const pt = arena.spawns[idx % arena.spawns.length];
            idx++;
            const ang = Math.atan2(arena.maelstromY - pt.y, arena.maelstromX - pt.x);
            s.x = pt.x;
            s.y = pt.y;
            s.hullAngle = ang;
            s.aimAngle = ang;
          }
        }
        return;
      }
      case 'input': {
        this.applyInputPacket(client, msg);
        return;
      }
      case 'voice_state': {
        const room = this.getClientRoom(client);
        if (!room) return;
        const ship = room.ships.get(client.id);
        if (!ship) return;
        const joined = Boolean(msg.joined);
        const muted = Boolean(msg.muted);
        ship.voiceJoined = joined;
        ship.voiceMuted = muted;
        ship.voiceSpeaking = joined && !muted && Boolean(msg.speaking);
        return;
      }
      case 'voice_signal': {
        const room = this.getClientRoom(client);
        if (!room || !msg.targetId || msg.targetId === client.id) return;
        const target = this.clients.get(msg.targetId);
        if (!target || target.roomId !== room.roomId) return;
        this.send(target.ws, {
          type: 'voice_signal',
          fromId: client.id,
          signal: msg.signal,
        });
        return;
      }
      case 'voice_ring': {
        const room = this.getClientRoom(client);
        if (!room || !msg.targetId || msg.targetId === client.id) return;
        const target = this.clients.get(msg.targetId);
        if (!target || target.roomId !== room.roomId) return;
        const senderShip = room.ships.get(client.id);
        this.send(target.ws, {
          type: 'voice_ring',
          fromId: client.id,
          fromName: senderShip?.name ?? client.name,
          fromColor: senderShip?.color ?? '#E9C46A',
        });
        return;
      }
      case 'voice_ring_reply': {
        const room = this.getClientRoom(client);
        if (!room || !msg.targetId || msg.targetId === client.id) return;
        const target = this.clients.get(msg.targetId);
        if (!target || target.roomId !== room.roomId) return;
        const senderShip = room.ships.get(client.id);
        this.send(target.ws, {
          type: 'voice_ring_reply',
          fromId: client.id,
          fromName: senderShip?.name ?? client.name,
          accepted: Boolean(msg.accepted),
        });
        return;
      }
    }
  }

  private getClientRoom(client: ConnectedClient): GameRoom | null {
    if (!client.roomId) return null;
    return this.rooms.get(client.roomId) ?? null;
  }

  private joinOrCreateRoom(
    client: ConnectedClient,
    msg: { roomId?: string; name: string; createPrivate?: boolean; quickPlay?: boolean; arenaId?: ArenaId }
  ): void {
    this.removeClientFromRoom(client);
    client.name = sanitizeName(msg.name);

    let room: GameRoom | undefined;

    if (msg.roomId) {
      const targetCode = msg.roomId.trim().toUpperCase();
      room = this.rooms.get(targetCode);
      if (!room) {
        this.send(client.ws, {
          type: 'error',
          message: `Room "${targetCode}" not found. Check the code or create a new skirmish.`,
        });
        return;
      }
    } else if (msg.quickPlay) {
      // Prefer open public rooms with humans that aren't full
      for (const candidate of this.rooms.values()) {
        if (!candidate.isPublic) continue;
        if (candidate.phase === 'MATCH_OVER') continue;
        const humanCount = Array.from(candidate.ships.values()).filter((s) => !s.isBot).length;
        if (humanCount > 0 && candidate.ships.size < MAX_PLAYERS) {
          room = candidate;
          break;
        }
      }
      // Also check rooms with bots if room is full of bots (replace a bot for real player!)
      if (!room) {
        for (const candidate of this.rooms.values()) {
          if (!candidate.isPublic || candidate.phase === 'MATCH_OVER') continue;
          const bots = Array.from(candidate.ships.values()).filter((s) => s.isBot);
          if (bots.length > 0) {
            candidate.ships.delete(bots[0].id);
            room = candidate;
            break;
          }
        }
      }
    }

    if (!room) {
      const chosenArena: ArenaId = isValidArenaId(msg.arenaId) ? msg.arenaId : 'archipelago';
      room = this.createRoom(client.id, !msg.createPrivate, chosenArena);
    }

    // If room is full of bots + humans, evict a bot so human can join
    if (room.ships.size >= MAX_PLAYERS) {
      const bot = Array.from(room.ships.values()).find((s) => s.isBot);
      if (bot) {
        room.ships.delete(bot.id);
      } else {
        this.send(client.ws, {
          type: 'error',
          message: `Room ${room.roomId} is full (${MAX_PLAYERS}/${MAX_PLAYERS} skippers).`,
        });
        return;
      }
    }

    room.emptySince = null;
    client.roomId = room.roomId;

    const ship = this.createShip(client.id, client.name, false, room);
    room.ships.set(client.id, ship);

    if (!room.ships.has(room.hostId) || room.ships.get(room.hostId)?.isBot) {
      room.hostId = client.id;
    }

    const arena = getArenaById(room.arenaId);
    this.send(client.ws, {
      type: 'joined',
      playerId: client.id,
      roomId: room.roomId,
      islands: arena.islands,
      snapshot: this.buildSnapshot(room, Date.now(), []),
    });
  }

  private createRoom(hostId: string, isPublic: boolean, arenaId: ArenaId): GameRoom {
    let roomId = generateRoomCode();
    while (this.rooms.has(roomId)) {
      roomId = generateRoomCode();
    }
    const room: GameRoom = {
      roomId,
      arenaId,
      isPublic,
      hostId,
      phase: 'LOBBY',
      countdownTimer: 0,
      matchTimer: MATCH_DURATION_SEC,
      targetKills: 7,
      stormRadius: 2250,
      winnerId: null,
      winnerName: null,
      ships: new Map(),
      projectiles: [],
      crates: [],
      killFeed: [],
      pendingFx: [],
      crateSpawnTimer: 3,
      nextProjectileId: 1,
      nextCrateId: 1,
      nextKillId: 1,
      emptySince: null,
    };
    this.rooms.set(roomId, room);
    return room;
  }

  private pickPaletteForRoom(room: GameRoom): { color: string; accent: string } {
    const usedColors = new Set(Array.from(room.ships.values()).map((s) => s.color));
    for (const entry of SHIP_PALETTE) {
      if (!usedColors.has(entry.color)) {
        return { color: entry.color, accent: entry.accent };
      }
    }
    const fallback = SHIP_PALETTE[room.ships.size % SHIP_PALETTE.length];
    return { color: fallback.color, accent: fallback.accent };
  }

  private findSafestSpawn(room: GameRoom, excludeId?: string): { x: number; y: number } {
    const arena = getArenaById(room.arenaId);
    let best = arena.spawns[0];
    let bestMinDist = -1;
    for (const pt of arena.spawns) {
      let minDist = Infinity;
      for (const other of room.ships.values()) {
        if (other.id === excludeId || !other.alive) continue;
        const d = Math.hypot(other.x - pt.x, other.y - pt.y);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = pt;
      }
    }
    return {
      x: best.x + (Math.random() - 0.5) * 40,
      y: best.y + (Math.random() - 0.5) * 40,
    };
  }

  private createShip(id: string, name: string, isBot: boolean, room: GameRoom): InternalShip {
    const arena = getArenaById(room.arenaId);
    const palette = this.pickPaletteForRoom(room);
    const spawn = this.findSafestSpawn(room, id);
    const angleToCenter = Math.atan2(arena.maelstromY - spawn.y, arena.maelstromX - spawn.x);
    return {
      id,
      name,
      color: palette.color,
      accentColor: palette.accent,
      isBot,
      ready: isBot,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      hullAngle: angleToCenter,
      aimAngle: angleToCenter,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnTimer: 0,
      shieldTimer: SHIELD_DURATION,
      dashCooldown: 0,
      dashActiveTimer: 0,
      powerup: null,
      powerupTimer: 0,
      kills: 0,
      deaths: 0,
      damageDealt: 0,
      pingMs: 0,
      voiceJoined: false,
      voiceMuted: false,
      voiceSpeaking: false,
      fireCooldown: 0,
      dashHitTargets: new Set(),
      lastAttackerId: null,
      lastAttackerTime: 0,
      input: {
        moveX: 0,
        moveY: 0,
        aimAngle: angleToCenter,
        fire: false,
        dash: false,
        fireQueued: false,
        dashQueued: false,
        lastSeq: 0,
      },
      aiThinkTimer: 0,
      aiStrafeSign: Math.random() > 0.5 ? 1 : -1,
    };
  }

  private addBotToRoom(room: GameRoom): void {
    const usedNames = new Set(Array.from(room.ships.values()).map((s) => s.name));
    const botName =
      BOT_NAMES.find((n) => !usedNames.has(n)) ?? `Bot-${this.botCounter}`;
    const botId = `bot-${this.botCounter++}`;
    const ship = this.createShip(botId, botName, true, room);
    room.ships.set(botId, ship);
  }

  private removeClientFromRoom(client: ConnectedClient): void {
    if (!client.roomId) return;
    const room = this.rooms.get(client.roomId);
    client.roomId = null;
    if (!room) return;

    room.ships.delete(client.id);

    const remainingHumans = Array.from(room.ships.values()).filter((s) => !s.isBot);
    if (remainingHumans.length === 0) {
      room.emptySince = Date.now();
    } else if (room.hostId === client.id) {
      room.hostId = remainingHumans[0].id;
    }
  }

  private applyInputPacket(client: ConnectedClient, pkt: ClientInputPacket): void {
    const room = this.getClientRoom(client);
    if (!room) return;
    const ship = room.ships.get(client.id);
    if (!ship) return;
    if (pkt.seq < ship.input.lastSeq) return;
    ship.input.lastSeq = pkt.seq;
    ship.input.moveX = clamp(pkt.moveX, -1, 1);
    ship.input.moveY = clamp(pkt.moveY, -1, 1);
    ship.input.aimAngle = Number.isFinite(pkt.aimAngle) ? pkt.aimAngle : ship.aimAngle;
    ship.input.fire = Boolean(pkt.fire);
    ship.input.dash = Boolean(pkt.dash);
    if (pkt.fire) ship.input.fireQueued = true;
    if (pkt.dash) ship.input.dashQueued = true;
  }

  private startCountdown(room: GameRoom): void {
    const arena = getArenaById(room.arenaId);
    room.phase = 'COUNTDOWN';
    room.countdownTimer = COUNTDOWN_SEC;
    room.matchTimer = MATCH_DURATION_SEC;
    room.stormRadius = 2250;
    room.winnerId = null;
    room.winnerName = null;
    room.projectiles = [];
    room.crates = [];
    room.killFeed = [];
    room.pendingFx = [];
    room.crateSpawnTimer = 2.5;

    let idx = 0;
    for (const ship of room.ships.values()) {
      const pt = arena.spawns[idx % arena.spawns.length];
      idx++;
      const angleToCenter = Math.atan2(arena.maelstromY - pt.y, arena.maelstromX - pt.x);
      ship.x = pt.x;
      ship.y = pt.y;
      ship.vx = 0;
      ship.vy = 0;
      ship.hullAngle = angleToCenter;
      ship.aimAngle = angleToCenter;
      ship.hp = ship.maxHp;
      ship.alive = true;
      ship.respawnTimer = 0;
      ship.shieldTimer = SHIELD_DURATION;
      ship.dashCooldown = 0;
      ship.dashActiveTimer = 0;
      ship.powerup = null;
      ship.powerupTimer = 0;
      ship.kills = 0;
      ship.deaths = 0;
      ship.damageDealt = 0;
      ship.fireCooldown = 0;
      ship.dashHitTargets.clear();
      ship.lastAttackerId = null;
    }
  }

  private stepAllRooms(dt: number, now: number): void {
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.emptySince !== null && now - room.emptySince > 25_000) {
        this.rooms.delete(roomId);
        continue;
      }

      if (room.phase === 'COUNTDOWN') {
        room.countdownTimer -= dt;
        if (room.countdownTimer <= 0) {
          room.countdownTimer = 0;
          room.phase = 'PLAYING';
        }
      } else if (room.phase === 'PLAYING') {
        this.stepPlayingRoom(room, dt, now);
      }

      const fxBatch = room.pendingFx.splice(0, room.pendingFx.length);
      const snapshot = this.buildSnapshot(room, now, fxBatch);
      const encoded = JSON.stringify({ type: 'state', snapshot } satisfies ServerMessage);

      for (const client of this.clients.values()) {
        if (client.roomId === roomId && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(encoded);
        }
      }
    }
  }

  private stepPlayingRoom(room: GameRoom, dt: number, now: number): void {
    const arena = getArenaById(room.arenaId);
    room.matchTimer = Math.max(0, room.matchTimer - dt);

    // Storm ring closes in during final 45 seconds
    if (room.matchTimer <= 45) {
      const t = 1 - room.matchTimer / 45;
      room.stormRadius = 2250 - t * 1690; // shrinks down to 560
    } else {
      room.stormRadius = 2250;
    }

    // Spawn supply crates periodically across the sea
    room.crateSpawnTimer -= dt;
    if (room.crateSpawnTimer <= 0) {
      room.crateSpawnTimer = 4.5;
      if (room.crates.length < 8) {
        this.spawnCrate(room);
      }
    }
    for (const crate of room.crates) {
      crate.bobPhase += dt * 2.5;
    }

    // Update AI inputs
    for (const ship of room.ships.values()) {
      if (ship.isBot && ship.alive) {
        this.updateBotAI(room, ship, dt);
      }
    }

    // Update ships
    for (const ship of room.ships.values()) {
      if (!ship.alive) {
        ship.respawnTimer -= dt;
        if (ship.respawnTimer <= 0) {
          this.respawnShip(room, ship);
        }
        continue;
      }

      ship.shieldTimer = Math.max(0, ship.shieldTimer - dt);
      ship.dashCooldown = Math.max(0, ship.dashCooldown - dt);
      ship.fireCooldown = Math.max(0, ship.fireCooldown - dt);
      if (ship.powerup) {
        ship.powerupTimer -= dt;
        if (ship.powerupTimer <= 0) {
          ship.powerup = null;
          ship.powerupTimer = 0;
        }
      }

      // Dash trigger
      const wantsDash = ship.input.dash || ship.input.dashQueued;
      ship.input.dashQueued = false;
      if (wantsDash && ship.dashCooldown <= 0 && ship.dashActiveTimer <= 0) {
        ship.dashActiveTimer = 0.24;
        ship.dashCooldown = 2.6;
        ship.dashHitTargets.clear();
        let dirX = ship.input.moveX;
        let dirY = ship.input.moveY;
        const mag = Math.hypot(dirX, dirY);
        if (mag > 0.05) {
          dirX /= mag;
          dirY /= mag;
        } else {
          dirX = Math.cos(ship.hullAngle);
          dirY = Math.sin(ship.hullAngle);
        }
        ship.vx = dirX * 860;
        ship.vy = dirY * 860;
        ship.hullAngle = Math.atan2(dirY, dirX);
        room.pendingFx.push({
          type: 'dash',
          x: ship.x,
          y: ship.y,
          angle: ship.hullAngle,
          ownerId: ship.id,
        });
      }

      if (ship.dashActiveTimer > 0) {
        ship.dashActiveTimer = Math.max(0, ship.dashActiveTimer - dt);
      } else {
        let mx = ship.input.moveX;
        let my = ship.input.moveY;
        const mag = Math.hypot(mx, my);
        if (mag > 1) {
          mx /= mag;
          my /= mag;
        }

        const speedBoost = ship.powerup === 'REPAIR' ? 1.15 : 1;
        const accel = 1620 * speedBoost;
        ship.vx += mx * accel * dt;
        ship.vy += my * accel * dt;

        // Water drag
        const drag = Math.exp(-4.2 * dt);
        ship.vx *= drag;
        ship.vy *= drag;

        // Clamp top normal speed
        const maxSpd = 395 * speedBoost;
        const spd = Math.hypot(ship.vx, ship.vy);
        if (spd > maxSpd) {
          ship.vx = (ship.vx / spd) * maxSpd;
          ship.vy = (ship.vy / spd) * maxSpd;
        }

        if (spd > 28) {
          const targetHull = Math.atan2(ship.vy, ship.vx);
          ship.hullAngle = lerpAngle(ship.hullAngle, targetHull, Math.min(1, dt * 10));
        }
      }

      // Maelstrom vortex pull + swirl in center
      const dxM = arena.maelstromX - ship.x;
      const dyM = arena.maelstromY - ship.y;
      const distM = Math.hypot(dxM, dyM);
      if (distM < arena.maelstromRadius + 40 && distM > 1) {
        const strength = (1 - distM / (arena.maelstromRadius + 40)) * 220;
        // Swirl tangential + gentle pull
        const nx = dxM / distM;
        const ny = dyM / distM;
        ship.vx += (-ny * strength * 1.15 + nx * strength * 0.45) * dt;
        ship.vy += (nx * strength * 1.15 + ny * strength * 0.45) * dt;

        if (distM < 34 && ship.shieldTimer <= 0) {
          this.damageShip(room, ship, 20 * dt, null, 'storm', now);
          ship.vx -= nx * 240 * dt;
          ship.vy -= ny * 240 * dt;
        }
      }

      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;
      ship.aimAngle = ship.input.aimAngle;

      // Arena walls
      if (ship.x < SHIP_RADIUS + 18) {
        ship.x = SHIP_RADIUS + 18;
        ship.vx = Math.max(0, ship.vx);
      } else if (ship.x > ARENA_WIDTH - SHIP_RADIUS - 18) {
        ship.x = ARENA_WIDTH - SHIP_RADIUS - 18;
        ship.vx = Math.min(0, ship.vx);
      }
      if (ship.y < SHIP_RADIUS + 18) {
        ship.y = SHIP_RADIUS + 18;
        ship.vy = Math.max(0, ship.vy);
      } else if (ship.y > ARENA_HEIGHT - SHIP_RADIUS - 18) {
        ship.y = ARENA_HEIGHT - SHIP_RADIUS - 18;
        ship.vy = Math.min(0, ship.vy);
      }

      // Island collisions
      for (const island of arena.islands) {
        const dx = ship.x - island.x;
        const dy = ship.y - island.y;
        const dist = Math.hypot(dx, dy);
        const minDist = island.radius + SHIP_RADIUS;
        if (dist < minDist && dist > 0.001) {
          const nx = dx / dist;
          const ny = dy / dist;
          ship.x = island.x + nx * minDist;
          ship.y = island.y + ny * minDist;
          const dot = ship.vx * nx + ship.vy * ny;
          if (dot < 0) {
            ship.vx -= dot * nx * 1.15;
            ship.vy -= dot * ny * 1.15;
          }
        }
      }

      // Storm ring damage
      const distCenter = Math.hypot(ship.x - arena.maelstromX, ship.y - arena.maelstromY);
      if (distCenter > room.stormRadius && ship.shieldTimer <= 0) {
        this.damageShip(room, ship, 16 * dt, null, 'storm', now);
      }

      // Supply crate pickup
      for (let i = room.crates.length - 1; i >= 0; i--) {
        const crate = room.crates[i];
        if (Math.hypot(ship.x - crate.x, ship.y - crate.y) < SHIP_RADIUS + 20) {
          this.applyPowerup(room, ship, crate.kind);
          room.pendingFx.push({
            type: 'pickup',
            x: crate.x,
            y: crate.y,
            kind: crate.kind,
            ownerId: ship.id,
          });
          room.crates.splice(i, 1);
        }
      }

      // Cannon fire
      const wantsFire = ship.input.fire || ship.input.fireQueued;
      ship.input.fireQueued = false;
      if (wantsFire && ship.fireCooldown <= 0) {
        this.fireCannon(room, ship);
      }
    }

    // Ship-vs-ship collision & dash ramming
    const aliveShips = Array.from(room.ships.values()).filter((s) => s.alive);
    for (let i = 0; i < aliveShips.length; i++) {
      for (let j = i + 1; j < aliveShips.length; j++) {
        const a = aliveShips[i];
        const b = aliveShips[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = SHIP_RADIUS * 2;
        if (dist < minDist && dist > 0.001) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Impulse exchange
          const dvx = a.vx - b.vx;
          const dvy = a.vy - b.vy;
          const impact = dvx * nx + dvy * ny;
          if (impact > 0) {
            a.vx -= nx * impact * 0.8;
            a.vy -= ny * impact * 0.8;
            b.vx += nx * impact * 0.8;
            b.vy += ny * impact * 0.8;
          }

          if (a.dashActiveTimer > 0 && !a.dashHitTargets.has(b.id) && b.shieldTimer <= 0) {
            a.dashHitTargets.add(b.id);
            b.vx += nx * 420;
            b.vy += ny * 420;
            this.damageShip(room, b, 24, a.id, 'ram', now);
          }
          if (b.dashActiveTimer > 0 && !b.dashHitTargets.has(a.id) && a.shieldTimer <= 0) {
            b.dashHitTargets.add(a.id);
            a.vx -= nx * 420;
            a.vy -= ny * 420;
            this.damageShip(room, a, 24, b.id, 'ram', now);
          }
        }
      }
    }

    // Step projectiles
    for (let i = room.projectiles.length - 1; i >= 0; i--) {
      const p = room.projectiles[i];
      p.ttl -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (
        p.ttl <= 0 ||
        p.x < 10 ||
        p.x > ARENA_WIDTH - 10 ||
        p.y < 10 ||
        p.y > ARENA_HEIGHT - 10
      ) {
        room.pendingFx.push({ type: 'splash', x: p.x, y: p.y, radius: p.heavy ? 18 : 11 });
        room.projectiles.splice(i, 1);
        continue;
      }

      // Island hit
      let hitIsland = false;
      for (const island of arena.islands) {
        if (Math.hypot(p.x - island.x, p.y - island.y) <= island.radius + p.radius) {
          room.pendingFx.push({ type: 'splash', x: p.x, y: p.y, radius: p.heavy ? 22 : 13 });
          hitIsland = true;
          break;
        }
      }
      if (hitIsland) {
        room.projectiles.splice(i, 1);
        continue;
      }

      // Ship hit
      let hitShip = false;
      for (const target of room.ships.values()) {
        if (!target.alive || target.id === p.ownerId) continue;
        if (target.dashActiveTimer > 0.08) continue; // Dash dodge i-frames!
        if (Math.hypot(p.x - target.x, p.y - target.y) <= SHIP_RADIUS + p.radius) {
          if (target.shieldTimer <= 0) {
            const pSpeed = Math.hypot(p.vx, p.vy) || 1;
            target.vx += (p.vx / pSpeed) * (p.heavy ? 240 : 120);
            target.vy += (p.vy / pSpeed) * (p.heavy ? 240 : 120);
            this.damageShip(room, target, p.damage, p.ownerId, 'cannon', now);
          } else {
            room.pendingFx.push({ type: 'splash', x: p.x, y: p.y, radius: 10 });
          }
          hitShip = true;
          break;
        }
      }
      if (hitShip) {
        room.projectiles.splice(i, 1);
      }
    }

    // Check win conditions
    let topKillShip: InternalShip | null = null;
    for (const s of room.ships.values()) {
      if (!topKillShip || s.kills > topKillShip.kills || (s.kills === topKillShip.kills && s.damageDealt > topKillShip.damageDealt)) {
        topKillShip = s;
      }
      if (s.kills >= room.targetKills) {
        this.finishMatch(room, s);
        return;
      }
    }

    if (room.matchTimer <= 0) {
      this.finishMatch(room, topKillShip);
    }
  }

  private finishMatch(room: GameRoom, winner: InternalShip | null): void {
    room.phase = 'MATCH_OVER';
    room.winnerId = winner?.id ?? null;
    room.winnerName = winner?.name ?? 'Draw';
  }

  private fireCannon(room: GameRoom, ship: InternalShip): void {
    const isTriple = ship.powerup === 'TRIPLE';
    const isRapid = ship.powerup === 'RAPID';
    const isHeavy = ship.powerup === 'HEAVY';

    ship.fireCooldown = isRapid ? 0.21 : isHeavy ? 0.56 : 0.4;
    const speed = isRapid ? 840 : isHeavy ? 640 : 730;
    const damage = isHeavy ? 38 : isTriple ? 18 : 24;
    const radius = isHeavy ? 10 : 6.5;
    const ttl = isHeavy ? 1.75 : 1.55;

    const angles = isTriple
      ? [ship.aimAngle - 0.16, ship.aimAngle, ship.aimAngle + 0.16]
      : [ship.aimAngle];

    for (const ang of angles) {
      const muzzleX = ship.x + Math.cos(ang) * (SHIP_RADIUS + 10);
      const muzzleY = ship.y + Math.sin(ang) * (SHIP_RADIUS + 10);
      room.projectiles.push({
        id: room.nextProjectileId++,
        ownerId: ship.id,
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(ang) * speed + ship.vx * 0.2,
        vy: Math.sin(ang) * speed + ship.vy * 0.2,
        radius,
        damage,
        heavy: isHeavy,
        color: ship.color,
        ttl,
      });
    }

    // Subtle recoil
    ship.vx -= Math.cos(ship.aimAngle) * (isHeavy ? 65 : 26);
    ship.vy -= Math.sin(ship.aimAngle) * (isHeavy ? 65 : 26);

    room.pendingFx.push({
      type: 'shot',
      x: ship.x + Math.cos(ship.aimAngle) * (SHIP_RADIUS + 10),
      y: ship.y + Math.sin(ship.aimAngle) * (SHIP_RADIUS + 10),
      angle: ship.aimAngle,
      ownerId: ship.id,
      heavy: isHeavy,
    });
  }

  private applyPowerup(room: GameRoom, ship: InternalShip, kind: PowerupKind): void {
    if (kind === 'REPAIR') {
      ship.hp = Math.min(ship.maxHp, ship.hp + 42);
      ship.powerup = 'REPAIR';
      ship.powerupTimer = 5;
      return;
    }
    ship.powerup = kind;
    ship.powerupTimer = kind === 'HEAVY' ? 9 : 11;
  }

  private damageShip(
    room: GameRoom,
    victim: InternalShip,
    amount: number,
    attackerId: string | null,
    method: 'cannon' | 'ram' | 'storm',
    now: number
  ): void {
    if (!victim.alive) return;
    victim.hp = Math.max(0, victim.hp - amount);

    if (attackerId) {
      victim.lastAttackerId = attackerId;
      victim.lastAttackerTime = now;
      const attacker = room.ships.get(attackerId);
      if (attacker) {
        attacker.damageDealt += Math.round(amount);
      }
    }

    if (method !== 'storm') {
      room.pendingFx.push({
        type: 'hit',
        x: victim.x,
        y: victim.y,
        targetId: victim.id,
        attackerId: attackerId ?? 'storm',
        damage: Math.round(amount),
        heavy: amount >= 24,
      });
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths += 1;
      victim.respawnTimer = RESPAWN_DELAY;
      victim.powerup = null;
      victim.powerupTimer = 0;

      // Credit kill (if storm killed within 4s of enemy hit, credit attacker!)
      let effectiveKillerId = attackerId;
      if (!effectiveKillerId && victim.lastAttackerId && now - victim.lastAttackerTime < 4500) {
        effectiveKillerId = victim.lastAttackerId;
      }
      const killer = effectiveKillerId ? room.ships.get(effectiveKillerId) : null;
      if (killer && killer.id !== victim.id) {
        killer.kills += 1;
      }

      room.pendingFx.push({
        type: 'sink',
        x: victim.x,
        y: victim.y,
        victimId: victim.id,
        killerId: killer?.id ?? 'storm',
        color: victim.color,
      });

      room.killFeed.unshift({
        id: room.nextKillId++,
        killerId: killer?.id ?? 'storm',
        killerName: killer?.name ?? 'The Sea',
        killerColor: killer?.color ?? '#64748B',
        victimId: victim.id,
        victimName: victim.name,
        victimColor: victim.color,
        method,
        timestamp: now,
      });
      if (room.killFeed.length > 5) {
        room.killFeed.length = 5;
      }
    }
  }

  private respawnShip(room: GameRoom, ship: InternalShip): void {
    const arena = getArenaById(room.arenaId);
    const pt = this.findSafestSpawn(room, ship.id);
    ship.x = pt.x;
    ship.y = pt.y;
    ship.vx = 0;
    ship.vy = 0;
    ship.hp = ship.maxHp;
    ship.alive = true;
    ship.shieldTimer = SHIELD_DURATION;
    ship.dashCooldown = 0;
    ship.dashActiveTimer = 0;
    ship.lastAttackerId = null;
    ship.hullAngle = Math.atan2(arena.maelstromY - ship.y, arena.maelstromX - ship.x);
    ship.aimAngle = ship.hullAngle;
  }

  private spawnCrate(room: GameRoom): void {
    const arena = getArenaById(room.arenaId);
    const kinds: PowerupKind[] = ['TRIPLE', 'RAPID', 'HEAVY', 'REPAIR'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    for (let tries = 0; tries < 12; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 220 + Math.random() * Math.min(1150, Math.max(200, room.stormRadius - 260));
      const x = clamp(arena.maelstromX + Math.cos(angle) * dist, 180, ARENA_WIDTH - 180);
      const y = clamp(arena.maelstromY + Math.sin(angle) * dist, 180, ARENA_HEIGHT - 180);
      const blocked = arena.islands.some(
        (isl) => Math.hypot(x - isl.x, y - isl.y) < isl.sandRadius + 30
      );
      if (!blocked) {
        room.crates.push({
          id: room.nextCrateId++,
          x,
          y,
          kind,
          bobPhase: Math.random() * Math.PI * 2,
        });
        return;
      }
    }
  }

  private updateBotAI(room: GameRoom, bot: InternalShip, dt: number): void {
    const arena = getArenaById(room.arenaId);
    bot.aiThinkTimer -= dt;
    if (bot.aiThinkTimer <= 0) {
      bot.aiThinkTimer = 0.45 + Math.random() * 0.45;
      if (Math.random() < 0.25) bot.aiStrafeSign *= -1;
    }

    // Find nearest enemy ship
    let nearestEnemy: InternalShip | null = null;
    let nearestEnemyDist = Infinity;
    for (const other of room.ships.values()) {
      if (other.id === bot.id || !other.alive) continue;
      const d = Math.hypot(other.x - bot.x, other.y - bot.y);
      if (d < nearestEnemyDist) {
        nearestEnemyDist = d;
        nearestEnemy = other;
      }
    }

    // Find nearest crate if injured or close
    let targetCrate: CrateState | null = null;
    let bestCrateDist = bot.hp < 65 ? 720 : 420;
    for (const c of room.crates) {
      const d = Math.hypot(c.x - bot.x, c.y - bot.y);
      if (d < bestCrateDist) {
        bestCrateDist = d;
        targetCrate = c;
      }
    }

    let steerX = 0;
    let steerY = 0;

    if (targetCrate) {
      const dx = targetCrate.x - bot.x;
      const dy = targetCrate.y - bot.y;
      const d = Math.hypot(dx, dy) || 1;
      steerX = dx / d;
      steerY = dy / d;
    } else if (nearestEnemy) {
      const dx = nearestEnemy.x - bot.x;
      const dy = nearestEnemy.y - bot.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      const strafeX = -ny * bot.aiStrafeSign;
      const strafeY = nx * bot.aiStrafeSign;

      if (d > 380) {
        steerX = nx * 0.8 + strafeX * 0.35;
        steerY = ny * 0.8 + strafeY * 0.35;
      } else if (d < 210) {
        steerX = -nx * 0.65 + strafeX * 0.75;
        steerY = -ny * 0.65 + strafeY * 0.75;
      } else {
        steerX = strafeX;
        steerY = strafeY;
      }
    }

    // Stay inside storm ring and away from maelstrom eye
    const toCenterX = arena.maelstromX - bot.x;
    const toCenterY = arena.maelstromY - bot.y;
    const distFromCenter = Math.hypot(toCenterX, toCenterY) || 1;
    if (distFromCenter > room.stormRadius - 120) {
      steerX += (toCenterX / distFromCenter) * 1.8;
      steerY += (toCenterY / distFromCenter) * 1.8;
    } else if (distFromCenter < arena.maelstromRadius + 20) {
      steerX -= (toCenterX / distFromCenter) * 1.4;
      steerY -= (toCenterY / distFromCenter) * 1.4;
    }

    // Avoid islands & edges
    for (const isl of arena.islands) {
      const dx = bot.x - isl.x;
      const dy = bot.y - isl.y;
      const d = Math.hypot(dx, dy);
      const safe = isl.radius + SHIP_RADIUS + 68;
      if (d < safe && d > 1) {
        const push = ((safe - d) / safe) * 2.2;
        steerX += (dx / d) * push;
        steerY += (dy / d) * push;
      }
    }
    if (bot.x < 120) steerX += 1.4;
    if (bot.x > ARENA_WIDTH - 120) steerX -= 1.4;
    if (bot.y < 120) steerY += 1.4;
    if (bot.y > ARENA_HEIGHT - 120) steerY -= 1.4;

    const mag = Math.hypot(steerX, steerY) || 1;
    bot.input.moveX = steerX / mag;
    bot.input.moveY = steerY / mag;

    // Aim & fire with basic lead
    bot.input.fire = false;
    bot.input.dash = false;
    if (nearestEnemy && nearestEnemyDist < 1150) {
      const travelTime = nearestEnemyDist / 730;
      const leadX = nearestEnemy.x + nearestEnemy.vx * travelTime * 0.75;
      const leadY = nearestEnemy.y + nearestEnemy.vy * travelTime * 0.75;
      bot.input.aimAngle = Math.atan2(leadY - bot.y, leadX - bot.x);

      // Check clear line of sight vs islands
      const steps = 6;
      let blocked = false;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const sx = bot.x + (nearestEnemy.x - bot.x) * t;
        const sy = bot.y + (nearestEnemy.y - bot.y) * t;
        if (arena.islands.some((isl) => Math.hypot(sx - isl.x, sy - isl.y) < isl.radius)) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        bot.input.fire = true;
      }
    }

    // Dodge incoming close projectiles
    if (bot.dashCooldown <= 0) {
      for (const p of room.projectiles) {
        if (p.ownerId === bot.id) continue;
        const d = Math.hypot(p.x - bot.x, p.y - bot.y);
        if (d < 125) {
          bot.input.dash = true;
          break;
        }
      }
    }
  }

  private buildSnapshot(room: GameRoom, now: number, fx: GameFxEvent[]): RoomSnapshot {
    const ships: ShipState[] = Array.from(room.ships.values()).map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      accentColor: s.accentColor,
      isBot: s.isBot,
      ready: s.ready,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      vx: Math.round(s.vx * 10) / 10,
      vy: Math.round(s.vy * 10) / 10,
      hullAngle: Math.round(s.hullAngle * 1000) / 1000,
      aimAngle: Math.round(s.aimAngle * 1000) / 1000,
      hp: Math.round(s.hp),
      maxHp: s.maxHp,
      alive: s.alive,
      respawnTimer: Math.max(0, Math.round(s.respawnTimer * 10) / 10),
      shieldTimer: Math.max(0, Math.round(s.shieldTimer * 10) / 10),
      dashCooldown: Math.max(0, Math.round(s.dashCooldown * 10) / 10),
      dashActiveTimer: Math.max(0, Math.round(s.dashActiveTimer * 100) / 100),
      powerup: s.powerup,
      powerupTimer: Math.max(0, Math.round(s.powerupTimer * 10) / 10),
      kills: s.kills,
      deaths: s.deaths,
      damageDealt: s.damageDealt,
      pingMs: s.pingMs,
      voiceJoined: s.voiceJoined,
      voiceMuted: s.voiceMuted,
      voiceSpeaking: s.voiceSpeaking,
    }));

    return {
      roomId: room.roomId,
      arenaId: room.arenaId,
      isPublic: room.isPublic,
      hostId: room.hostId,
      phase: room.phase,
      countdownTimer: Math.max(0, Math.ceil(room.countdownTimer)),
      matchTimer: Math.max(0, Math.ceil(room.matchTimer)),
      targetKills: room.targetKills,
      stormRadius: Math.round(room.stormRadius),
      maxPlayers: MAX_PLAYERS,
      winnerId: room.winnerId,
      winnerName: room.winnerName,
      ships,
      projectiles: room.projectiles.map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx * 10) / 10,
        vy: Math.round(p.vy * 10) / 10,
        radius: p.radius,
        damage: p.damage,
        heavy: p.heavy,
        color: p.color,
        ttl: p.ttl,
      })),
      crates: room.crates,
      killFeed: room.killFeed,
      fx,
      serverTime: now,
    };
  }
}
