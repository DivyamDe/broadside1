export type PowerupKind = 'TRIPLE' | 'RAPID' | 'HEAVY' | 'REPAIR';

export type RoomPhase = 'LOBBY' | 'COUNTDOWN' | 'PLAYING' | 'MATCH_OVER';

export type ArenaId = 'archipelago' | 'bastion_strait' | 'atoll_ring' | 'volcanic_caldera';

export interface IslandObstacle {
  id: string;
  x: number;
  y: number;
  radius: number;
  sandRadius: number;
  hasFort: boolean;
  seed: number;
}

export interface ArenaBiome {
  oceanTint: string;
  fogColor: string;
  skyTint: string;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
}

export interface ArenaDefinition {
  id: ArenaId;
  name: string;
  subtitle: string;
  maelstromX: number;
  maelstromY: number;
  maelstromRadius: number;
  biome: ArenaBiome;
  islands: IslandObstacle[];
  spawns: Array<{ x: number; y: number }>;
  wrecks: Array<[number, number, number]>;
}

export interface ShipState {
  id: string;
  name: string;
  color: string;
  accentColor: string;
  isBot: boolean;
  ready: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hullAngle: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  shieldTimer: number;
  dashCooldown: number;
  dashActiveTimer: number;
  powerup: PowerupKind | null;
  powerupTimer: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  pingMs: number;
  voiceJoined: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
}

export interface ProjectileState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  heavy: boolean;
  color: string;
  ttl: number;
}

export interface CrateState {
  id: number;
  x: number;
  y: number;
  kind: PowerupKind;
  bobPhase: number;
}

export interface KillFeedEntry {
  id: number;
  killerId: string;
  killerName: string;
  killerColor: string;
  victimId: string;
  victimName: string;
  victimColor: string;
  method: 'cannon' | 'ram' | 'storm';
  timestamp: number;
}

export type GameFxEvent =
  | { type: 'shot'; x: number; y: number; angle: number; ownerId: string; heavy: boolean }
  | { type: 'hit'; x: number; y: number; targetId: string; attackerId: string; damage: number; heavy: boolean }
  | { type: 'splash'; x: number; y: number; radius: number }
  | { type: 'sink'; x: number; y: number; victimId: string; killerId: string; color: string }
  | { type: 'dash'; x: number; y: number; angle: number; ownerId: string }
  | { type: 'pickup'; x: number; y: number; kind: PowerupKind; ownerId: string };

export interface RoomSnapshot {
  roomId: string;
  arenaId: ArenaId;
  isPublic: boolean;
  hostId: string;
  phase: RoomPhase;
  countdownTimer: number;
  matchTimer: number;
  targetKills: number;
  stormRadius: number;
  maxPlayers: number;
  winnerId: string | null;
  winnerName: string | null;
  ships: ShipState[];
  projectiles: ProjectileState[];
  crates: CrateState[];
  killFeed: KillFeedEntry[];
  fx: GameFxEvent[];
  serverTime: number;
}

export interface PublicRoomSummary {
  roomId: string;
  arenaId: ArenaId;
  hostName: string;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  phase: RoomPhase;
}

export interface ClientInputPacket {
  type: 'input';
  seq: number;
  moveX: number;
  moveY: number;
  aimAngle: number;
  fire: boolean;
  dash: boolean;
}

export interface VoiceIceCandidate {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type VoiceSignalPayload =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: VoiceIceCandidate };

export type ClientMessage =
  | {
      type: 'join';
      roomId?: string;
      name: string;
      createPrivate?: boolean;
      quickPlay?: boolean;
      arenaId?: ArenaId;
    }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'rematch' }
  | { type: 'add_bot' }
  | { type: 'remove_bot' }
  | { type: 'update_settings'; targetKills?: number; isPublic?: boolean; arenaId?: ArenaId }
  | { type: 'voice_state'; joined: boolean; muted: boolean; speaking: boolean }
  | { type: 'voice_signal'; targetId: string; signal: VoiceSignalPayload }
  | { type: 'voice_ring'; targetId: string }
  | { type: 'voice_ring_reply'; targetId: string; accepted: boolean }
  | { type: 'leave' }
  | { type: 'ping'; clientTime: number }
  | ClientInputPacket;

export type ServerMessage =
  | { type: 'joined'; playerId: string; roomId: string; islands: IslandObstacle[]; snapshot: RoomSnapshot }
  | { type: 'state'; snapshot: RoomSnapshot }
  | { type: 'voice_signal'; fromId: string; signal: VoiceSignalPayload }
  | { type: 'voice_ring'; fromId: string; fromName: string; fromColor: string }
  | { type: 'voice_ring_reply'; fromId: string; fromName: string; accepted: boolean }
  | { type: 'error'; message: string }
  | { type: 'pong'; clientTime: number; serverTime: number };

export const ARENA_WIDTH = 3600;
export const ARENA_HEIGHT = 2400;
export const SHIP_RADIUS = 24;
export const MAELSTROM_X = ARENA_WIDTH / 2;
export const MAELSTROM_Y = ARENA_HEIGHT / 2;
export const MAELSTROM_RADIUS = 165;

export const SHIP_PALETTE = [
  { color: '#E63946', accent: '#FFB4A2', name: 'Crimson' },
  { color: '#F4A261', accent: '#FFE5B4', name: 'Sovereign' },
  { color: '#2A9D8F', accent: '#A8E6CF', name: 'Emerald' },
  { color: '#4EA8DE', accent: '#BDE0FE', name: 'Cobalt' },
  { color: '#A78BFA', accent: '#DDD6FE', name: 'Amethyst' },
  { color: '#E9C46A', accent: '#FFF3B0', name: 'Aurelia' },
] as const;

const DEFAULT_SPAWNS = [
  { x: 240, y: 220 },
  { x: 3360, y: 220 },
  { x: 240, y: 2180 },
  { x: 3360, y: 2180 },
  { x: 1200, y: 220 },
  { x: 2400, y: 220 },
  { x: 1200, y: 2180 },
  { x: 2400, y: 2180 },
];

export const ARENA_MAPS: ArenaDefinition[] = [
  {
    id: 'archipelago',
    name: 'Sunken Archipelago',
    subtitle: '12 balanced bastions & tropical reefs',
    maelstromX: 1800,
    maelstromY: 1200,
    maelstromRadius: 165,
    biome: {
      oceanTint: '#CFEFF8',
      fogColor: '#4B8EB5',
      skyTint: '#FFFFFF',
      sunColor: '#FFF0D4',
      sunIntensity: 2.25,
      hemiSky: '#A5D8FF',
      hemiGround: '#0A314A',
    },
    islands: [
      { id: 'nw-bastion', x: 540, y: 420, radius: 92, sandRadius: 122, hasFort: true, seed: 11 },
      { id: 'ne-bastion', x: 3060, y: 420, radius: 92, sandRadius: 122, hasFort: true, seed: 23 },
      { id: 'sw-bastion', x: 540, y: 1980, radius: 92, sandRadius: 122, hasFort: true, seed: 37 },
      { id: 'se-bastion', x: 3060, y: 1980, radius: 92, sandRadius: 122, hasFort: true, seed: 53 },
      { id: 'north-citadel', x: 1800, y: 460, radius: 82, sandRadius: 110, hasFort: true, seed: 67 },
      { id: 'south-citadel', x: 1800, y: 1940, radius: 82, sandRadius: 110, hasFort: true, seed: 79 },
      { id: 'west-reef', x: 860, y: 1200, radius: 64, sandRadius: 88, hasFort: false, seed: 101 },
      { id: 'east-reef', x: 2740, y: 1200, radius: 64, sandRadius: 88, hasFort: false, seed: 113 },
      { id: 'nw-atoll', x: 1180, y: 740, radius: 54, sandRadius: 76, hasFort: false, seed: 131 },
      { id: 'ne-atoll', x: 2420, y: 740, radius: 54, sandRadius: 76, hasFort: false, seed: 149 },
      { id: 'sw-atoll', x: 1180, y: 1660, radius: 54, sandRadius: 76, hasFort: false, seed: 163 },
      { id: 'se-atoll', x: 2420, y: 1660, radius: 54, sandRadius: 76, hasFort: false, seed: 181 },
    ],
    spawns: DEFAULT_SPAWNS,
    wrecks: [
      [400, 820, 0.4],
      [3200, 1580, 2.5],
      [1350, 220, 1.1],
      [2250, 2180, -0.8],
      [760, 1740, 1.9],
      [2840, 660, -2.1],
    ],
  },
  {
    id: 'bastion_strait',
    name: 'Bastion Strait',
    subtitle: 'Twin fortress gates & golden dusk crossfire',
    maelstromX: 1800,
    maelstromY: 1200,
    maelstromRadius: 130,
    biome: {
      oceanTint: '#A5D4EA',
      fogColor: '#698BA8',
      skyTint: '#FFDCC2',
      sunColor: '#FFD29D',
      sunIntensity: 2.35,
      hemiSky: '#FCD9B6',
      hemiGround: '#132B42',
    },
    islands: [
      // Central twin-gate naval forts guarding the main channel
      { id: 'gate-nw', x: 1320, y: 840, radius: 98, sandRadius: 126, hasFort: true, seed: 201 },
      { id: 'gate-ne', x: 2280, y: 840, radius: 98, sandRadius: 126, hasFort: true, seed: 215 },
      { id: 'gate-sw', x: 1320, y: 1560, radius: 98, sandRadius: 126, hasFort: true, seed: 229 },
      { id: 'gate-se', x: 2280, y: 1560, radius: 98, sandRadius: 126, hasFort: true, seed: 241 },
      // East/West flanking harbor fortresses
      { id: 'west-guard', x: 560, y: 1200, radius: 86, sandRadius: 114, hasFort: true, seed: 257 },
      { id: 'east-guard', x: 3040, y: 1200, radius: 86, sandRadius: 114, hasFort: true, seed: 271 },
      // Outer headland reefs
      { id: 'north-head', x: 1800, y: 340, radius: 66, sandRadius: 92, hasFort: false, seed: 283 },
      { id: 'south-head', x: 1800, y: 2060, radius: 66, sandRadius: 92, hasFort: false, seed: 299 },
      { id: 'west-shoal-n', x: 740, y: 520, radius: 52, sandRadius: 74, hasFort: false, seed: 311 },
      { id: 'east-shoal-s', x: 2860, y: 1880, radius: 52, sandRadius: 74, hasFort: false, seed: 325 },
    ],
    spawns: [
      { x: 250, y: 260 },
      { x: 3350, y: 260 },
      { x: 250, y: 2140 },
      { x: 3350, y: 2140 },
      { x: 240, y: 1200 },
      { x: 3360, y: 1200 },
      { x: 1800, y: 170 },
      { x: 1800, y: 2230 },
    ],
    wrecks: [
      [1800, 740, 0.7],
      [1800, 1660, -2.2],
      [980, 1200, 1.5],
      [2620, 1200, -0.4],
      [420, 1820, 2.3],
      [3180, 580, -1.6],
    ],
  },
  {
    id: 'atoll_ring',
    name: 'Emerald Atoll Ring',
    subtitle: 'Wide coral lagoon for high-speed duels',
    maelstromX: 1800,
    maelstromY: 1200,
    maelstromRadius: 145,
    biome: {
      oceanTint: '#B8F3EC',
      fogColor: '#3C93A4',
      skyTint: '#F2FBFF',
      sunColor: '#FFF7DF',
      sunIntensity: 2.35,
      hemiSky: '#BAE6FD',
      hemiGround: '#0A3E4A',
    },
    islands: [
      // Outer ring of 8 tropical palm atolls leaving a huge open turquoise lagoon inside
      { id: 'ring-n', x: 1800, y: 420, radius: 74, sandRadius: 108, hasFort: false, seed: 401 },
      { id: 'ring-s', x: 1800, y: 1980, radius: 74, sandRadius: 108, hasFort: false, seed: 419 },
      { id: 'ring-w', x: 680, y: 1200, radius: 78, sandRadius: 112, hasFort: true, seed: 433 },
      { id: 'ring-e', x: 2920, y: 1200, radius: 78, sandRadius: 112, hasFort: true, seed: 449 },
      { id: 'ring-nw', x: 980, y: 580, radius: 60, sandRadius: 90, hasFort: false, seed: 461 },
      { id: 'ring-ne', x: 2620, y: 580, radius: 60, sandRadius: 90, hasFort: false, seed: 479 },
      { id: 'ring-sw', x: 980, y: 1820, radius: 60, sandRadius: 90, hasFort: false, seed: 491 },
      { id: 'ring-se', x: 2620, y: 1820, radius: 60, sandRadius: 90, hasFort: false, seed: 509 },
    ],
    spawns: DEFAULT_SPAWNS,
    wrecks: [
      [1340, 1200, 0.9],
      [2260, 1200, -1.7],
      [1800, 820, 2.7],
      [1800, 1580, -0.5],
      [380, 620, 1.3],
      [3220, 1780, -2.6],
    ],
  },
  {
    id: 'volcanic_caldera',
    name: 'Obsidian Caldera',
    subtitle: 'Dense basalt spires & fierce central vortex',
    maelstromX: 1800,
    maelstromY: 1200,
    maelstromRadius: 210,
    biome: {
      oceanTint: '#90B8D4',
      fogColor: '#355674',
      skyTint: '#D8B4A0',
      sunColor: '#FFBB88',
      sunIntensity: 2.1,
      hemiSky: '#93C5FD',
      hemiGround: '#081826',
    },
    islands: [
      // Inner caldera crags circling a stronger maelstrom
      { id: 'caldera-n', x: 1800, y: 690, radius: 64, sandRadius: 88, hasFort: false, seed: 601 },
      { id: 'caldera-s', x: 1800, y: 1710, radius: 64, sandRadius: 88, hasFort: false, seed: 617 },
      { id: 'caldera-w', x: 1210, y: 1200, radius: 66, sandRadius: 90, hasFort: false, seed: 631 },
      { id: 'caldera-e', x: 2390, y: 1200, radius: 66, sandRadius: 90, hasFort: false, seed: 647 },
      // Mid-ring fortified redoubts & basalt stacks
      { id: 'crag-nw', x: 820, y: 560, radius: 84, sandRadius: 112, hasFort: true, seed: 661 },
      { id: 'crag-ne', x: 2780, y: 560, radius: 84, sandRadius: 112, hasFort: true, seed: 677 },
      { id: 'crag-sw', x: 820, y: 1840, radius: 84, sandRadius: 112, hasFort: true, seed: 691 },
      { id: 'crag-se', x: 2780, y: 1840, radius: 84, sandRadius: 112, hasFort: true, seed: 709 },
      { id: 'spike-wnw', x: 480, y: 1020, radius: 52, sandRadius: 72, hasFort: false, seed: 727 },
      { id: 'spike-ene', x: 3120, y: 1380, radius: 52, sandRadius: 72, hasFort: false, seed: 739 },
      { id: 'spike-n', x: 1320, y: 360, radius: 54, sandRadius: 74, hasFort: false, seed: 751 },
      { id: 'spike-s', x: 2280, y: 2040, radius: 54, sandRadius: 74, hasFort: false, seed: 769 },
    ],
    spawns: [
      { x: 260, y: 240 },
      { x: 3340, y: 240 },
      { x: 260, y: 2160 },
      { x: 3340, y: 2160 },
      { x: 1800, y: 210 },
      { x: 1800, y: 2190 },
      { x: 260, y: 1460 },
      { x: 3340, y: 940 },
    ],
    wrecks: [
      [1460, 860, 0.3],
      [2140, 1540, -2.5],
      [2140, 860, 1.4],
      [1460, 1540, -1.2],
      [620, 1480, 2.0],
      [2980, 920, -0.7],
    ],
  },
];

export const ARCHIPELAGO_ISLANDS: IslandObstacle[] = ARENA_MAPS[0].islands;

export function getArenaById(arenaId?: ArenaId | string | null): ArenaDefinition {
  return ARENA_MAPS.find((a) => a.id === arenaId) ?? ARENA_MAPS[0];
}

export function isValidArenaId(value: unknown): value is ArenaId {
  return typeof value === 'string' && ARENA_MAPS.some((a) => a.id === value);
}

