import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Pause,
  Play,
  Plus,
  Minus,
  RefreshCw,
  Users,
  Volume2,
  VolumeX,
  LogOut,
  Bot,
  Gamepad2,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Headphones,
  Compass,
  Download,
  Maximize2,
  Minimize2,
  Share2,
  Vibrate,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { MobileControls, MobileInputState } from './src__components__MobileControls.tsx';
import { navalAudio } from './src__game__soundEffects.ts';
import { BroadsideThreeEngine } from './src__game__threeEngine.ts';
import { useMobileFeatures } from './src__game__useMobileFeatures.ts';
import { useMultiplayerClient, VoiceServerMessage } from './src__game__useMultiplayerClient.ts';
import { usePWAInstall } from './src__game__usePWAInstall.ts';
import { useVoiceChat } from './src__game__useVoiceChat.ts';
import {
  ARENA_HEIGHT,
  ARENA_MAPS,
  ARENA_WIDTH,
  ArenaDefinition,
  ArenaId,
  getArenaById,
  PowerupKind,
  RoomSnapshot,
} from './src__shared__gameTypes.ts';

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function powerupLabel(kind: PowerupKind): string {
  switch (kind) {
    case 'TRIPLE':
      return 'Triple Volley';
    case 'RAPID':
      return 'Rapid Cannon';
    case 'HEAVY':
      return 'Heavy Mortar';
    case 'REPAIR':
      return 'Hull Surge';
  }
}

function ArenaChartPreview({ arena }: { arena: ArenaDefinition }) {
  return (
    <svg
      viewBox={`0 0 ${ARENA_WIDTH} ${ARENA_HEIGHT}`}
      className="w-full h-auto block rounded bg-[#071F31]"
      aria-hidden="true"
    >
      <circle
        cx={arena.maelstromX}
        cy={arena.maelstromY}
        r={arena.maelstromRadius}
        fill="#041522"
        stroke="#38BDF8"
        strokeOpacity="0.45"
        strokeWidth="22"
      />
      {arena.islands.map((isl) => (
        <g key={isl.id}>
          <circle cx={isl.x} cy={isl.y} r={isl.sandRadius} fill="#C2A373" fillOpacity="0.45" />
          <circle cx={isl.x} cy={isl.y} r={isl.radius} fill="#4D7C5D" />
          {isl.hasFort && (
            <rect
              x={isl.x - 30}
              y={isl.y - 30}
              width={60}
              height={60}
              fill="#E9C46A"
              rx="6"
            />
          )}
        </g>
      ))}
    </svg>
  );
}

function TacticalMinimap({
  snapshot,
  playerId,
  compact,
}: {
  snapshot: RoomSnapshot;
  playerId: string | null;
  compact: boolean;
}) {
  const arena = getArenaById(snapshot.arenaId);
  return (
    <div
      className={`rounded-lg bg-[#081C2B]/85 border border-[#E9C46A]/25 p-1.5 space-y-1 ${
        compact ? 'w-32 sm:w-40' : 'w-44 sm:w-52'
      }`}
    >
      <svg
        viewBox={`0 0 ${ARENA_WIDTH} ${ARENA_HEIGHT}`}
        className="w-full h-auto block rounded bg-[#0A2940]"
      >
        {/* Nautical grid crosshairs */}
        <line
          x1={ARENA_WIDTH / 2}
          y1={0}
          x2={ARENA_WIDTH / 2}
          y2={ARENA_HEIGHT}
          stroke="#F4EFE6"
          strokeOpacity="0.08"
          strokeWidth="12"
        />
        <line
          x1={0}
          y1={ARENA_HEIGHT / 2}
          x2={ARENA_WIDTH}
          y2={ARENA_HEIGHT / 2}
          stroke="#F4EFE6"
          strokeOpacity="0.08"
          strokeWidth="12"
        />

        {/* Maelstrom vortex */}
        <circle
          cx={arena.maelstromX}
          cy={arena.maelstromY}
          r={arena.maelstromRadius}
          fill="#041522"
          stroke="#38BDF8"
          strokeOpacity="0.45"
          strokeWidth="18"
          strokeDasharray="48 36"
        />

        {/* Arena Islands */}
        {arena.islands.map((isl) => (
          <g key={isl.id}>
            <circle cx={isl.x} cy={isl.y} r={isl.sandRadius} fill="#C2A373" fillOpacity="0.45" />
            <circle cx={isl.x} cy={isl.y} r={isl.radius} fill="#4D7C5D" />
            {isl.hasFort && (
              <rect
                x={isl.x - 28}
                y={isl.y - 28}
                width={56}
                height={56}
                fill="#E9C46A"
                rx="6"
              />
            )}
          </g>
        ))}

        {/* Closing Storm Perimeter */}
        {snapshot.stormRadius < 2240 && (
          <circle
            cx={arena.maelstromX}
            cy={arena.maelstromY}
            r={snapshot.stormRadius}
            fill="none"
            stroke="#EF4444"
            strokeWidth="26"
            strokeOpacity="0.78"
            strokeDasharray="70 40"
          />
        )}

        {/* Supply Crates */}
        {snapshot.crates.map((c) => (
          <circle key={c.id} cx={c.x} cy={c.y} r={34} fill="#FCD34D" />
        ))}

        {/* Fleet Ships */}
        {snapshot.ships.map((s) => {
          if (!s.alive) return null;
          if (s.id === playerId) {
            const deg = (s.hullAngle * 180) / Math.PI;
            return (
              <g key={s.id} transform={`translate(${s.x}, ${s.y}) rotate(${deg})`}>
                <polygon
                  points="86,0 -58,-52 -32,0 -58,52"
                  fill="#FEF08A"
                  stroke="#081C2B"
                  strokeWidth="18"
                />
              </g>
            );
          }
          return (
            <circle
              key={s.id}
              cx={s.x}
              cy={s.y}
              r={46}
              fill={s.color}
              stroke="#081C2B"
              strokeWidth="14"
            />
          );
        })}
      </svg>
      <div className="text-[10px] text-[#F4EFE6]/70 text-center truncate">{arena.name}</div>
    </div>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BroadsideThreeEngine | null>(null);

  const [callsign, setCallsign] = useState<string>(() => {
    try {
      return localStorage.getItem('broadside_callsign') || '';
    } catch {
      return '';
    }
  });
  const [joinCode, setJoinCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().slice(0, 6);
  });
  const [selectedArena, setSelectedArena] = useState<ArenaId>('archipelago');
  const [muted, setMuted] = useState<boolean>(() => navalAudio.isMuted());
  const [paused, setPaused] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [showIOSGuide, setShowIOSGuide] = useState<boolean>(false);
  const [webglLost, setWebglLost] = useState<boolean>(false);
  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 768
    );
  });

  const mobileInputRef = useRef<MobileInputState>({
    moveX: 0,
    moveY: 0,
    aimAngle: null,
    fire: false,
    dashQueued: false,
  });

  const handleSnapshot = useCallback((pid: string | null, snap: RoomSnapshot | null) => {
    engineRef.current?.setSession(pid, snap);
  }, []);

  const voiceHandlerRef = useRef<((msg: VoiceServerMessage) => void) | null>(null);
  const handleVoiceServerMsg = useCallback((msg: VoiceServerMessage) => {
    voiceHandlerRef.current?.(msg);
  }, []);

  const {
    status,
    playerId,
    roomId,
    snapshot,
    pingMs,
    errorMsg,
    publicRooms,
    setErrorMsg,
    fetchPublicRooms,
    quickPlay,
    createPrivateRoom,
    joinRoomByCode,
    leaveRoom,
    sendInput,
    sendAction,
  } = useMultiplayerClient(handleSnapshot, handleVoiceServerMsg);

  const voice = useVoiceChat({
    playerId,
    snapshot,
    sendMessage: sendAction,
  });
  voiceHandlerRef.current = voice.handleVoiceMessage;

  const isPlayingPhase = Boolean(
    snapshot && (snapshot.phase === 'PLAYING' || snapshot.phase === 'COUNTDOWN')
  );
  const pwa = usePWAInstall();
  const mobile = useMobileFeatures(isPlayingPhase && !paused);

  const fxHapticsRef = useRef(mobile.triggerFxHaptics);
  fxHapticsRef.current = mobile.triggerFxHaptics;
  const tiltEnabledRef = useRef(mobile.tiltEnabled);
  tiltEnabledRef.current = mobile.tiltEnabled;
  const autoFireRef = useRef(mobile.autoFire);
  autoFireRef.current = mobile.autoFire;
  const liveMatchPlayingRef = useRef(false);
  liveMatchPlayingRef.current = Boolean(snapshot && snapshot.phase === 'PLAYING' && !paused);

  // Persist callsign
  useEffect(() => {
    try {
      if (callsign.trim()) {
        localStorage.setItem('broadside_callsign', callsign.trim());
      }
    } catch {
      // ignore
    }
  }, [callsign]);

  // Mount Three.js 3D Engine once in isolated DOM container
  useEffect(() => {
    const mount = mountRef.current;
    const labels = labelsRef.current;
    if (!mount || !labels) return;

    const engine = new BroadsideThreeEngine(
      mount,
      labels,
      (lost) => {
        setWebglLost(lost);
      },
      (pid, events) => {
        fxHapticsRef.current(pid, events);
      }
    );
    engineRef.current = engine;
    engine.start();

    const onResize = () => engine.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Sync camera zoom preference with 3D engine & support 2-finger pinch zoom
  useEffect(() => {
    engineRef.current?.setCameraZoom(mobile.cameraZoom);
  }, [mobile.cameraZoom]);

  const cameraZoomRef = useRef(mobile.cameraZoom);
  cameraZoomRef.current = mobile.cameraZoom;
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchStartZoom = cameraZoomRef.current;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 10) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const ratio = pinchStartDist / Math.max(10, dist);
        mobile.setCameraZoom(pinchStartZoom * ratio);
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, [mobile.setCameraZoom]);

  // Preview selected 3D arena while on title screen
  useEffect(() => {
    engineRef.current?.setPreviewArena(selectedArena);
  }, [selectedArena]);

  // Audio bell on countdown transitions
  const lastCountdownRef = useRef<number>(0);
  const lastPhaseRef = useRef<string | null>(null);
  useEffect(() => {
    if (!snapshot) {
      lastCountdownRef.current = 0;
      lastPhaseRef.current = null;
      return;
    }
    if (snapshot.phase === 'COUNTDOWN' && snapshot.countdownTimer !== lastCountdownRef.current) {
      lastCountdownRef.current = snapshot.countdownTimer;
      if (snapshot.countdownTimer > 0) {
        navalAudio.playBell(false);
      }
    }
    if (lastPhaseRef.current === 'COUNTDOWN' && snapshot.phase === 'PLAYING') {
      navalAudio.playBell(true);
    }
    lastPhaseRef.current = snapshot.phase;
  }, [snapshot]);

  const inActiveMatchRef = useRef(false);
  inActiveMatchRef.current = Boolean(
    snapshot && (snapshot.phase === 'PLAYING' || snapshot.phase === 'COUNTDOWN') && !paused
  );
  const inRoomRef = useRef(false);
  inRoomRef.current = Boolean(roomId);
  const touchModeRef = useRef(touchMode);
  touchModeRef.current = touchMode;

  const heldKeysRef = useRef<Set<string>>(new Set());
  const mouseFireRef = useRef<boolean>(false);
  const queuedFireRef = useRef<boolean>(false);
  const queuedDashRef = useRef<boolean>(false);
  const lastHeadingRef = useRef<number>(0);

  // Input listeners & 30Hz input pump (desktop + mobile merged seamlessly)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape' && inRoomRef.current) {
        e.preventDefault();
        setPaused((prev) => !prev);
        return;
      }

      if (isTyping) return;

      if (!inRoomRef.current && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        navalAudio.unlock();
        if (joinCode.trim()) {
          joinRoomByCode(callsign, joinCode);
        } else {
          quickPlay(callsign, selectedArena);
        }
        return;
      }

      navalAudio.unlock();
      const k = e.key.toLowerCase();
      heldKeysRef.current.add(k);

      if (k === ' ') {
        e.preventDefault();
        if (!e.repeat) queuedFireRef.current = true;
      }
      if (k === 'shift') {
        if (!e.repeat) queuedDashRef.current = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeysRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      heldKeysRef.current.clear();
      mouseFireRef.current = false;
      mobileInputRef.current.moveX = 0;
      mobileInputRef.current.moveY = 0;
      mobileInputRef.current.fire = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      engineRef.current?.setMouseScreen(e.clientX, e.clientY);
    };

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, input, a')) return;
      navalAudio.unlock();
      if (!inActiveMatchRef.current || touchModeRef.current) return;
      if (e.button === 0) {
        mouseFireRef.current = true;
        queuedFireRef.current = true;
      } else if (e.button === 2) {
        queuedDashRef.current = true;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        mouseFireRef.current = false;
      }
    };

    const onTouchStart = () => {
      navalAudio.unlock();
      if (!touchModeRef.current) {
        setTouchMode(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('touchstart', onTouchStart, { passive: true });

    const interval = window.setInterval(() => {
      if (!inRoomRef.current || !inActiveMatchRef.current) return;
      const keys = heldKeysRef.current;
      let mx = mobileInputRef.current.moveX;
      let my = mobileInputRef.current.moveY;
      if (tiltEnabledRef.current && Math.hypot(mx, my) < 0.08) {
        mx = mobile.tiltVectorRef.current.x;
        my = mobile.tiltVectorRef.current.y;
      }
      if (keys.has('w') || keys.has('arrowup')) my -= 1;
      if (keys.has('s') || keys.has('arrowdown')) my += 1;
      if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
      if (keys.has('d') || keys.has('arrowright')) mx += 1;

      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      if (mag > 0.15) {
        lastHeadingRef.current = Math.atan2(my, mx);
      }

      const fire =
        mouseFireRef.current ||
        keys.has(' ') ||
        queuedFireRef.current ||
        mobileInputRef.current.fire ||
        (touchModeRef.current && autoFireRef.current && liveMatchPlayingRef.current);
      const dash =
        keys.has('shift') || queuedDashRef.current || mobileInputRef.current.dashQueued;
      queuedFireRef.current = false;
      queuedDashRef.current = false;
      mobileInputRef.current.dashQueued = false;

      let aim = lastHeadingRef.current;
      if (mobileInputRef.current.aimAngle !== null) {
        aim = mobileInputRef.current.aimAngle;
      } else if (touchModeRef.current && engineRef.current) {
        aim = engineRef.current.getBestAutoAimAngle();
      } else if (engineRef.current) {
        aim = engineRef.current.getAimAngle(lastHeadingRef.current);
      }

      sendInput(mx, my, aim, fire, dash);
    }, 33);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchstart', onTouchStart);
    };
  }, [callsign, joinCode, joinRoomByCode, mobile.tiltVectorRef, quickPlay, selectedArena, sendInput]);

  const toggleMute = () => {
    const next = !muted;
    navalAudio.setMuted(next);
    setMuted(next);
  };

  const handleCopyInvite = async () => {
    if (!roomId) return;
    const result = await mobile.shareInvite(roomId);
    if (result === 'copied' || result === 'shared') {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleLeave = () => {
    voice.leaveCall(true);
    setPaused(false);
    leaveRoom();
  };

  const myShip = useMemo(
    () => snapshot?.ships.find((s) => s.id === playerId) ?? null,
    [snapshot, playerId]
  );

  const rankedShips = useMemo(() => {
    if (!snapshot) return [];
    return [...snapshot.ships].sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return b.damageDealt - a.damageDealt;
    });
  }, [snapshot]);

  const humanPeers = useMemo(
    () => (snapshot ? snapshot.ships.filter((s) => !s.isBot && s.id !== playerId) : []),
    [snapshot, playerId]
  );

  const activeVoiceShips = useMemo(
    () =>
      snapshot
        ? snapshot.ships.filter(
            (s) => !s.isBot && (s.voiceJoined || (s.id === playerId && voice.inCall))
          )
        : [],
    [snapshot, playerId, voice.inCall]
  );

  const isHost = Boolean(snapshot && playerId && snapshot.hostId === playerId);
  const botCount = snapshot ? snapshot.ships.filter((s) => s.isBot).length : 0;

  const isPlayingView = Boolean(
    snapshot && (snapshot.phase === 'PLAYING' || snapshot.phase === 'COUNTDOWN')
  );

  return (
    <div
      className="relative w-screen h-[100dvh] overflow-hidden bg-[#081C2B] text-[#F4EFE6]"
      style={{ touchAction: isPlayingView ? 'none' : 'auto' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Isolated Three.js WebGL Mount */}
      <div
        ref={mountRef}
        className={`absolute inset-0 ${isPlayingView && !paused && !touchMode ? 'cursor-crosshair' : 'cursor-default'}`}
      />

      {/* Direct-DOM Projected 3D Nameplates */}
      <div ref={labelsRef} className="absolute inset-0 pointer-events-none overflow-hidden" />

      {webglLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#081C2B] p-6 text-center">
          <div className="max-w-sm space-y-3">
            <h2 className="font-display text-2xl font-bold">3D Graphics Paused</h2>
            <p className="text-sm text-[#F4EFE6]/75">
              Your device temporarily paused WebGL rendering. Reload or switch back to resume the battle.
            </p>
          </div>
        </div>
      )}

      {/* INCOMING PLAYER VOICE CALL BANNER */}
      {snapshot && voice.incomingCall && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md rounded-xl bg-[#0B2234] border-2 border-[#2A9D8F] p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#123D3B] flex items-center justify-center text-[#5EEAD4] shrink-0">
              <PhoneIncoming className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#5EEAD4]">Incoming Crew Call</div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#F4EFE6] truncate">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: voice.incomingCall.fromColor }}
                />
                <span className="truncate">{voice.incomingCall.fromName}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={voice.declineIncomingCall}
              className="min-h-[44px] px-3 py-2 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] text-[#FEE2E2] text-xs font-bold transition-colors cursor-pointer"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() => void voice.acceptIncomingCall()}
              className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#2A9D8F] hover:bg-[#238579] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Answer
            </button>
          </div>
        </div>
      )}

      {/* CALL NOTICE TOAST */}
      {snapshot && voice.callNotice && !voice.incomingCall && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-3.5 py-2 rounded-lg bg-[#0B2234]/95 border border-[#E9C46A]/40 text-xs font-semibold text-[#FEF08A]">
          {voice.callNotice}
        </div>
      )}

      {/* TITLE SCREEN */}
      {!snapshot && (
        <div className="absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-6 md:p-10 bg-gradient-to-r from-[#071826]/90 via-[#071826]/55 to-transparent overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-xs tracking-wide text-[#F4EFE6]/70">
              3D Archipelago Skirmish · 2–6 Players Online
            </div>
            <div className="flex items-center gap-2">
              {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
                <button
                  type="button"
                  onClick={() => {
                    if (pwa.isInstallable) {
                      void pwa.install();
                    } else if (pwa.isIOS) {
                      setShowIOSGuide(true);
                    }
                  }}
                  className="flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-bold rounded-lg bg-[#2A9D8F] hover:bg-[#238579] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{pwa.isInstallable ? 'Install App' : 'Add to Home'}</span>
                </button>
              )}
              {pwa.canFullscreen && touchMode && (
                <button
                  type="button"
                  onClick={() => void pwa.toggleFullscreen()}
                  aria-label={pwa.isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#0B2234]/90 border border-[#F4EFE6]/15 text-[#F4EFE6]/90 hover:border-[#F4EFE6]/35 transition-colors cursor-pointer"
                >
                  {pwa.isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="flex items-center gap-2 min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0B2234]/90 border border-[#F4EFE6]/15 text-[#F4EFE6]/90 hover:border-[#F4EFE6]/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{muted ? 'Muted' : 'Sound On'}</span>
              </button>
            </div>
          </div>

          <div className="w-full max-w-lg my-4 sm:my-auto">
            <div className="mb-4 sm:mb-6">
              <svg
                viewBox="0 0 380 86"
                className="w-full max-w-[300px] sm:max-w-[360px] h-auto"
                role="img"
                aria-label="Broadside"
              >
                <g transform="translate(36, 43)">
                  <circle cx="0" cy="0" r="28" fill="none" stroke="#E9C46A" strokeWidth="1.5" strokeOpacity="0.45" />
                  <circle cx="0" cy="0" r="22" fill="#0B2234" fillOpacity="0.85" stroke="#F4A261" strokeWidth="1.5" />
                  <path d="M0 -18 L4 -4 L18 0 L4 4 L0 18 L-4 4 L-18 0 L-4 -4 Z" fill="#E9C46A" />
                  <line x1="-13" y1="-13" x2="13" y2="13" stroke="#F4EFE6" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="13" y1="-13" x2="-13" y2="13" stroke="#F4EFE6" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cx="0" cy="0" r="4" fill="#0B2234" stroke="#E9C46A" strokeWidth="1.5" />
                </g>
                <text
                  x="80"
                  y="49"
                  fill="#F4EFE6"
                  fontFamily="Fraunces, Georgia, serif"
                  fontSize="42"
                  fontWeight="700"
                  letterSpacing="-0.5"
                >
                  Broadside
                </text>
                <text
                  x="82"
                  y="70"
                  fill="#E9C46A"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="12.5"
                  fontWeight="600"
                  letterSpacing="0.8"
                >
                  3D ONLINE NAVAL ARENA
                </text>
              </svg>
              <p className="mt-1.5 text-sm text-[#F4EFE6]/80 max-w-md leading-relaxed">
                Command 3D brigantines across sunlit islands, fire broadsides, and sink rival captains in real-time multiplayer rooms.
              </p>
            </div>

            {errorMsg && (
              <div className="mb-3 px-4 py-2.5 rounded-lg bg-[#7F1D1D]/95 border border-[#FCA5A5]/35 text-sm text-[#FEE2E2] flex items-center justify-between gap-4">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-xs font-semibold underline shrink-0 min-h-[36px] px-2 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="p-4 sm:p-5 rounded-xl bg-[#0B2234]/95 border border-[#F4EFE6]/15 space-y-3.5">
              <div>
                <label htmlFor="callsign" className="block text-xs font-semibold text-[#F4EFE6]/75 mb-1.5">
                  Captain Callsign
                </label>
                <input
                  id="callsign"
                  type="text"
                  maxLength={16}
                  value={callsign}
                  onChange={(e) => setCallsign(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-[#071622] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6] placeholder:text-[#F4EFE6]/35 focus:outline-none focus:border-[#F4A261]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-[#F4EFE6]/75">Sea Arena</span>
                  <span className="text-[11px] text-[#E9C46A]/90">
                    {getArenaById(selectedArena).subtitle}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {ARENA_MAPS.map((arena) => {
                    const active = selectedArena === arena.id;
                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => setSelectedArena(arena.id)}
                        className={`min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#12334D] border-[#E9C46A] text-[#FEF08A]'
                            : 'bg-[#071622] border-[#F4EFE6]/10 text-[#F4EFE6]/75 hover:border-[#F4EFE6]/30'
                        }`}
                      >
                        <div className="truncate">{arena.name}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                <button
                  type="button"
                  disabled={status === 'connecting'}
                  onClick={() => {
                    navalAudio.unlock();
                    quickPlay(callsign, selectedArena);
                  }}
                  className="flex-1 min-h-[48px] flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#E63946] hover:bg-[#D62839] disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{status === 'connecting' ? 'Connecting...' : 'Quick Play'}</span>
                </button>

                <button
                  type="button"
                  disabled={status === 'connecting'}
                  onClick={() => {
                    navalAudio.unlock();
                    createPrivateRoom(callsign, selectedArena);
                  }}
                  className="min-h-[48px] px-4 py-3 rounded-lg bg-[#12334D] hover:bg-[#184263] border border-[#F4EFE6]/15 text-[#F4EFE6] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Create Private Room
                </button>
              </div>

              <div className="pt-3 border-t border-[#F4EFE6]/10 flex items-center gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Room code (e.g. K7MP)"
                  aria-label="Room code"
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#071622] border border-[#F4EFE6]/15 text-sm font-mono uppercase tracking-wider text-[#F4EFE6] placeholder:text-[#F4EFE6]/35 placeholder:normal-case placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:border-[#F4A261]"
                />
                <button
                  type="button"
                  disabled={!joinCode.trim() || status === 'connecting'}
                  onClick={() => {
                    navalAudio.unlock();
                    joinRoomByCode(callsign, joinCode);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F4A261] hover:bg-[#E78F48] disabled:opacity-45 text-[#081C2B] text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Join Room
                </button>
              </div>

              {/* Open Public Skirmishes */}
              <div className="pt-3 border-t border-[#F4EFE6]/10">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[#F4EFE6]/75">Open Skirmishes</span>
                  <button
                    type="button"
                    onClick={() => void fetchPublicRooms()}
                    className="flex items-center gap-1 min-h-[36px] px-2 text-xs text-[#E9C46A] hover:text-[#F4EFE6] transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {publicRooms.length === 0 ? (
                  <p className="text-xs text-[#F4EFE6]/50">
                    No open public rooms yet. Tap Quick Play to open one.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-28 overflow-y-auto">
                    {publicRooms.map((r) => (
                      <button
                        key={r.roomId}
                        type="button"
                        onClick={() => {
                          navalAudio.unlock();
                          joinRoomByCode(callsign, r.roomId);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-lg bg-[#071622]/90 hover:bg-[#12334D] border border-[#F4EFE6]/10 text-left text-xs transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-mono font-bold text-[#E9C46A]">{r.roomId}</span>
                          <span className="text-[#F4EFE6]/50">·</span>
                          <span className="truncate text-[#F4EFE6]/90">{r.hostName}</span>
                          <span className="text-[#F4EFE6]/50">·</span>
                          <span className="truncate text-[#93C5FD]">
                            {getArenaById(r.arenaId).name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[#F4EFE6]/70 tabular-nums shrink-0">
                          <span>
                            {r.humanCount + r.botCount}/{r.maxPlayers}
                          </span>
                          <span>·</span>
                          <span>{r.phase === 'LOBBY' ? 'Waiting' : 'In Battle'}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="text-xs text-[#F4EFE6]/70 tracking-wide shrink-0 pt-2">
            {touchMode
              ? 'Left Stick Move · Drag Fire Pad to Aim & Shoot · Dash Button to Ram'
              : 'WASD Move · Mouse Aim · Click or Space Fire · Shift or Right Click Dash · Esc Pause'}
          </div>
        </div>
      )}

      {/* LOBBY WAITING ROOM */}
      {snapshot && snapshot.phase === 'LOBBY' && (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-3 sm:p-4 bg-[#061520]/65">
          <div className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl bg-[#0B2234]/95 border border-[#F4EFE6]/15 p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4EFE6]/10 pb-4">
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F4EFE6]">
                  Skirmish Staging
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#F4EFE6]/70 tabular-nums">
                  <span>
                    Room <strong className="font-mono text-[#E9C46A]">{snapshot.roomId}</strong>
                  </span>
                  <span>·</span>
                  <span>{getArenaById(snapshot.arenaId).name}</span>
                  <span>·</span>
                  <span>{snapshot.isPublic ? 'Public Match' : 'Private Room'}</span>
                  <span>·</span>
                  <span>First to {snapshot.targetKills} Sinks</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-lg bg-[#12334D] hover:bg-[#184263] border border-[#F4EFE6]/15 text-xs font-semibold text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-4 h-4 text-[#2A9D8F]" />
                  ) : typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                    <Share2 className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>
                    {copiedLink
                      ? 'Invite Shared'
                      : typeof navigator !== 'undefined' && typeof navigator.share === 'function'
                      ? 'Share Invite'
                      : 'Copy Invite Link'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLeave}
                  className="flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-transparent hover:bg-[#F4EFE6]/10 border border-[#F4EFE6]/15 text-xs font-semibold text-[#F4EFE6]/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Leave</span>
                </button>
              </div>
            </div>

            {/* Voice Call Bar */}
            <div className="rounded-lg bg-[#071622] border border-[#F4EFE6]/15 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    voice.inCall
                      ? voice.localSpeaking
                        ? 'bg-[#2A9D8F] text-white'
                        : 'bg-[#12334D] text-[#5EEAD4]'
                      : 'bg-[#12334D] text-[#E9C46A]'
                  }`}
                >
                  {voice.listenOnly ? (
                    <Headphones className="w-4 h-4" />
                  ) : voice.inCall && voice.micMuted ? (
                    <MicOff className="w-4 h-4 text-[#FCA5A5]" />
                  ) : (
                    <PhoneCall className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#F4EFE6]">
                    {voice.inCall
                      ? voice.listenOnly
                        ? 'Voice Call · Listening Only'
                        : voice.micMuted
                        ? 'Voice Call · Mic Muted'
                        : voice.localSpeaking
                        ? 'Voice Call · Talking'
                        : 'Voice Call · Mic Live'
                      : 'Crew Voice Call'}
                  </div>
                  <div className="text-[11px] text-[#F4EFE6]/65 truncate">
                    {voice.micError
                      ? voice.micError
                      : voice.inCall
                      ? `${activeVoiceShips.length} skipper${activeVoiceShips.length === 1 ? '' : 's'} connected in this room`
                      : 'Talk in real time or call individual players below'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!voice.inCall ? (
                  <button
                    type="button"
                    onClick={() => void voice.joinCall()}
                    className="flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#2A9D8F] hover:bg-[#238579] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>Join Voice Call</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void voice.toggleMicMute()}
                      className={`flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        voice.micMuted
                          ? 'bg-[#7F1D1D]/90 border-[#FCA5A5]/30 text-[#FEE2E2]'
                          : 'bg-[#12334D] border-[#2A9D8F]/50 text-[#5EEAD4]'
                      }`}
                    >
                      {voice.micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>{voice.listenOnly ? 'Enable Mic' : voice.micMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => voice.leaveCall(true)}
                      aria-label="Leave voice call"
                      className="flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] text-[#FEE2E2] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>Hang Up</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Roster */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="flex items-center gap-2 text-xs font-semibold text-[#F4EFE6]/75">
                  <Users className="w-4 h-4" />
                  <span>
                    Skippers ({snapshot.ships.length}/{snapshot.maxPlayers})
                  </span>
                </span>

                {isHost && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={snapshot.ships.length >= snapshot.maxPlayers}
                      onClick={() => sendAction({ type: 'add_bot' })}
                      className="flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-lg bg-[#12334D] hover:bg-[#184263] disabled:opacity-40 text-xs font-semibold text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add AI Skipper</span>
                    </button>
                    {botCount > 0 && (
                      <button
                        type="button"
                        onClick={() => sendAction({ type: 'remove_bot' })}
                        className="flex items-center gap-1 min-h-[44px] px-3 py-1.5 rounded-lg bg-[#12334D] hover:bg-[#184263] text-xs font-semibold text-[#F4EFE6]/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                        <span>Remove AI</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {snapshot.ships.map((s) => {
                  const isMe = s.id === playerId;
                  const isPeerInVoice = isMe ? voice.inCall : s.voiceJoined;
                  const isPeerSpeaking = isMe ? voice.localSpeaking && !voice.micMuted : s.voiceSpeaking;
                  const isPeerMuted = Boolean(voice.mutedPeers[s.id]);
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#071622] border transition-colors ${
                        isPeerSpeaking ? 'border-[#2A9D8F]' : 'border-[#F4EFE6]/10'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3.5 h-3.5 rounded-sm shrink-0"
                          style={{ backgroundColor: s.color }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold truncate">{s.name}</span>
                            {s.isBot && <Bot className="w-3.5 h-3.5 text-[#F4EFE6]/50 shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#F4EFE6]/60">
                            {isMe && <span className="text-[#E9C46A] font-semibold">You</span>}
                            {s.id === snapshot.hostId && (
                              <>
                                {isMe && <span>·</span>}
                                <span>Host</span>
                              </>
                            )}
                            {s.isBot && <span>Bot</span>}
                            {!s.isBot && s.id !== snapshot.hostId && (
                              <>
                                {isMe && <span>·</span>}
                                <span className={s.ready ? 'text-[#2A9D8F] font-semibold' : ''}>
                                  {s.ready ? 'Ready' : 'Waiting'}
                                </span>
                              </>
                            )}
                            {isPeerInVoice && (
                              <>
                                <span>·</span>
                                <span
                                  className={
                                    isPeerSpeaking
                                      ? 'text-[#5EEAD4] font-semibold'
                                      : s.voiceMuted
                                      ? 'text-[#FCA5A5]'
                                      : 'text-[#93C5FD]'
                                  }
                                >
                                  {isPeerSpeaking ? 'Talking' : s.voiceMuted ? 'Mic Muted' : 'In Call'}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {!s.isBot && !isMe && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isPeerInVoice ? (
                            <button
                              type="button"
                              onClick={() => voice.togglePeerMute(s.id)}
                              aria-label={isPeerMuted ? `Unmute ${s.name}` : `Mute ${s.name}`}
                              className={`min-h-[44px] px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                                isPeerMuted
                                  ? 'bg-[#7F1D1D]/80 border-[#FCA5A5]/30 text-[#FEE2E2]'
                                  : 'bg-[#12334D] border-[#F4EFE6]/15 text-[#F4EFE6]'
                              }`}
                            >
                              {isPeerMuted ? (
                                <VolumeX className="w-3.5 h-3.5" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>{isPeerMuted ? 'Muted' : 'Hear'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={voice.ringingTargetId === s.id}
                              onClick={() => void voice.callPlayer(s.id, s.name)}
                              className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#12334D] hover:bg-[#184263] disabled:opacity-65 border border-[#2A9D8F]/40 text-[#5EEAD4] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{voice.ringingTargetId === s.id ? 'Ringing...' : 'Call'}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sea Chart Arena Selector */}
            <div className="pt-3 border-t border-[#F4EFE6]/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#F4EFE6]/75">Battle Sea Chart</span>
                <span className="text-xs text-[#E9C46A]">
                  {getArenaById(snapshot.arenaId).subtitle}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ARENA_MAPS.map((arena) => {
                  const selected = snapshot.arenaId === arena.id;
                  return (
                    <button
                      key={arena.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => sendAction({ type: 'update_settings', arenaId: arena.id })}
                      className={`p-2 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'bg-[#12334D] border-[#E9C46A] text-[#FEF08A]'
                          : isHost
                          ? 'bg-[#071622] border-[#F4EFE6]/10 text-[#F4EFE6]/75 hover:border-[#F4EFE6]/30 cursor-pointer'
                          : 'bg-[#071622]/70 border-[#F4EFE6]/10 text-[#F4EFE6]/50 opacity-70'
                      }`}
                    >
                      <ArenaChartPreview arena={arena} />
                      <div className="mt-1.5 text-xs font-semibold truncate">{arena.name}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Host Match Settings & Start CTA */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#F4EFE6]/10">
              {isHost ? (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-[#F4EFE6]/70">Target Sinks</span>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#071622] border border-[#F4EFE6]/10">
                    {[5, 7, 10].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => sendAction({ type: 'update_settings', targetKills: val })}
                        className={`min-h-[38px] px-3 py-1 rounded-md text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          snapshot.targetKills === val
                            ? 'bg-[#F4A261] text-[#081C2B]'
                            : 'text-[#F4EFE6]/75 hover:text-[#F4EFE6]'
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#F4EFE6]/65">
                  Waiting for host to launch the skirmish...
                </div>
              )}

              <div className="flex items-center gap-3 ml-auto">
                {!isHost && myShip && (
                  <button
                    type="button"
                    onClick={() => sendAction({ type: 'set_ready', ready: !myShip.ready })}
                    className={`min-h-[48px] px-5 py-2.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      myShip.ready
                        ? 'bg-[#12334D] text-[#F4EFE6] border border-[#F4EFE6]/20'
                        : 'bg-[#2A9D8F] hover:bg-[#238579] text-white'
                    }`}
                  >
                    {myShip.ready ? 'Cancel Ready' : 'Ready Up'}
                  </button>
                )}

                {isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      navalAudio.unlock();
                      sendAction({ type: 'start_match' });
                    }}
                    className="min-h-[48px] flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#E63946] hover:bg-[#D62839] text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start Match</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* IN-GAME HUD (Low-Occlusion Perimeter Clusters, Mobile & Desktop Responsive) */}
      {snapshot && isPlayingView && (
        <div className="safe-area-hud absolute inset-0 z-10 pointer-events-none sm:p-4 flex flex-col justify-between">
          {/* Top Row */}
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            {/* Top-Left: Ship Hull, Dash, Active Ammo & Compact Touch Minimap */}
            <div className="flex flex-col items-start gap-2">
              <div className="w-40 sm:w-56 rounded-lg bg-[#081C2B]/85 border border-[#F4EFE6]/15 px-2.5 py-2 sm:px-3.5 sm:py-2.5 space-y-1.5">
                {myShip ? (
                  <>
                    <div className="flex items-center justify-between text-xs gap-1">
                      <span className="font-semibold text-[#F4EFE6] truncate">{myShip.name}</span>
                      <span className="font-mono font-bold tabular-nums text-[#E9C46A] shrink-0">
                        {myShip.hp}/{myShip.maxHp}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-sm bg-[#04101B] overflow-hidden">
                      <div
                        className="h-full transition-[transform] duration-150 origin-left"
                        style={{
                          transform: `scaleX(${Math.max(0, Math.min(1, myShip.hp / myShip.maxHp))})`,
                          backgroundColor:
                            myShip.hp > 45 ? myShip.color : myShip.hp > 22 ? '#F59E0B' : '#EF4444',
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#F4EFE6]/75 tabular-nums gap-1">
                      <span>
                        Dash{' '}
                        <strong className={myShip.dashCooldown <= 0 ? 'text-[#2A9D8F]' : 'text-[#F4EFE6]/70'}>
                          {myShip.dashCooldown <= 0 ? 'Ready' : `${myShip.dashCooldown.toFixed(1)}s`}
                        </strong>
                      </span>
                      {myShip.powerup && (
                        <span className="text-[#FCD34D] font-semibold truncate">
                          {powerupLabel(myShip.powerup)} {Math.ceil(myShip.powerupTimer)}s
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-[#F4EFE6]/70">Spectating</div>
                )}
              </div>

              {touchMode && (
                <TacticalMinimap snapshot={snapshot} playerId={playerId} compact />
              )}
            </div>

            {/* Top-Center: Match Clock & Target */}
            <div className="rounded-lg bg-[#081C2B]/85 border border-[#F4EFE6]/15 px-3 py-1.5 sm:px-4 sm:py-2 text-center shrink-0">
              <div
                className={`font-mono text-base sm:text-xl font-bold tabular-nums leading-tight ${
                  snapshot.matchTimer <= 35 ? 'text-[#F87171]' : 'text-[#F4EFE6]'
                }`}
              >
                {formatClock(snapshot.matchTimer)}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#F4EFE6]/65 tabular-nums">
                {snapshot.matchTimer <= 35
                  ? 'Storm Closing'
                  : `First to ${snapshot.targetKills}`}
              </div>
            </div>

            {/* Top-Right: Compact Leaderboard & Utility Controls */}
            <div className="flex flex-col items-end gap-1.5 sm:gap-2">
              <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
                <div className="hidden sm:block px-2.5 py-1.5 rounded-lg bg-[#081C2B]/85 border border-[#F4EFE6]/15 text-xs font-mono tabular-nums text-[#F4EFE6]/75">
                  Room {snapshot.roomId} · {pingMs} ms
                </div>

                {!voice.inCall ? (
                  <button
                    type="button"
                    onClick={() => void voice.joinCall()}
                    aria-label="Join voice call"
                    className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-[#123D3B]/90 hover:bg-[#2A9D8F] border border-[#2A9D8F]/50 text-[#5EEAD4] hover:text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span className="hidden sm:inline">Voice</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void voice.toggleMicMute()}
                      aria-label={voice.micMuted ? 'Unmute microphone' : 'Mute microphone'}
                      className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        voice.micMuted
                          ? 'bg-[#7F1D1D]/90 border-[#FCA5A5]/40 text-[#FEE2E2]'
                          : voice.localSpeaking
                          ? 'bg-[#2A9D8F] border-[#5EEAD4] text-white'
                          : 'bg-[#123D3B]/90 border-[#2A9D8F]/50 text-[#5EEAD4]'
                      }`}
                    >
                      {voice.micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span className="hidden sm:inline">
                        {voice.listenOnly ? 'Listen' : voice.micMuted ? 'Muted' : 'Mic On'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => voice.leaveCall(true)}
                      aria-label="Leave voice call"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#7F1D1D]/90 hover:bg-[#991B1B] border border-[#FCA5A5]/30 text-[#FEE2E2] transition-colors cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#081C2B]/85 hover:bg-[#12334D] border border-[#F4EFE6]/15 text-[#F4EFE6] transition-colors cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setPaused(true)}
                  aria-label="Pause menu"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#081C2B]/85 hover:bg-[#12334D] border border-[#F4EFE6]/15 text-[#F4EFE6] transition-colors cursor-pointer"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>

              <div className="hidden sm:block w-52 rounded-lg bg-[#081C2B]/85 border border-[#F4EFE6]/15 px-3 py-2 space-y-1">
                {rankedShips.slice(0, 4).map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between text-xs ${
                      s.id === playerId ? 'text-[#FEF08A] font-semibold' : 'text-[#F4EFE6]/85'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="truncate">{s.name}</span>
                    </div>
                    <span className="font-mono tabular-nums shrink-0">{s.kills}</span>
                  </div>
                ))}
              </div>

              {/* Active Voice Speakers & Quick Direct Call */}
              {(activeVoiceShips.length > 0 || humanPeers.length > 0) && (
                <div className="pointer-events-auto w-44 sm:w-52 rounded-lg bg-[#081C2B]/85 border border-[#2A9D8F]/35 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-[#5EEAD4]">
                    <span>Crew Radio</span>
                    <span>{activeVoiceShips.length} live</span>
                  </div>
                  {snapshot.ships
                    .filter((s) => !s.isBot)
                    .map((s) => {
                      const isMe = s.id === playerId;
                      const inVoice = isMe ? voice.inCall : s.voiceJoined;
                      const speaking = isMe
                        ? voice.localSpeaking && !voice.micMuted
                        : s.voiceSpeaking;
                      const peerMuted = Boolean(voice.mutedPeers[s.id]);
                      return (
                        <div key={s.id} className="flex items-center justify-between gap-1.5 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-xs shrink-0 ${
                                speaking
                                  ? 'bg-[#5EEAD4]'
                                  : inVoice
                                  ? 'bg-[#2A9D8F]/70'
                                  : 'bg-[#F4EFE6]/25'
                              }`}
                            />
                            <span
                              className={`truncate ${
                                speaking
                                  ? 'text-[#5EEAD4] font-semibold'
                                  : inVoice
                                  ? 'text-[#F4EFE6]'
                                  : 'text-[#F4EFE6]/55'
                              }`}
                            >
                              {s.name}
                            </span>
                          </div>
                          {!isMe && inVoice && (
                            <button
                              type="button"
                              onClick={() => voice.togglePeerMute(s.id)}
                              aria-label={peerMuted ? `Unmute ${s.name}` : `Mute ${s.name}`}
                              className="px-1.5 py-0.5 rounded bg-[#12334D] text-[10px] font-semibold text-[#F4EFE6]/85 hover:text-white cursor-pointer shrink-0"
                            >
                              {peerMuted ? 'Muted' : 'Mute'}
                            </button>
                          )}
                          {!isMe && !inVoice && (
                            <button
                              type="button"
                              disabled={voice.ringingTargetId === s.id}
                              onClick={() => void voice.callPlayer(s.id, s.name)}
                              className="px-1.5 py-0.5 rounded bg-[#123D3B] hover:bg-[#2A9D8F] text-[10px] font-semibold text-[#5EEAD4] hover:text-white cursor-pointer shrink-0"
                            >
                              {voice.ringingTargetId === s.id ? 'Ring...' : 'Call'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>

          {/* Center Countdown / Respawn Banner */}
          {snapshot.phase === 'COUNTDOWN' && (
            <div className="mx-auto my-auto text-center">
              <div className="text-xs font-semibold tracking-wider text-[#E9C46A] mb-1">
                MAN THE CANNONS
              </div>
              <div className="font-display text-6xl sm:text-7xl font-bold tabular-nums text-[#F4EFE6]">
                {snapshot.countdownTimer > 0 ? snapshot.countdownTimer : 'FIRE'}
              </div>
            </div>
          )}

          {snapshot.phase === 'PLAYING' && myShip && !myShip.alive && (
            <div className="mx-auto my-auto px-5 py-3 rounded-xl bg-[#081C2B]/90 border border-[#F4EFE6]/20 text-center">
              <div className="font-display text-xl font-bold text-[#F4EFE6]">Ship Sunk</div>
              <div className="text-xs text-[#E9C46A] tabular-nums mt-1">
                Respawning in {Math.ceil(myShip.respawnTimer)}s
              </div>
            </div>
          )}

          {/* Bottom Row: Subtle Kill Feed + Desktop Tactical Nautical Chart */}
          <div className={`flex items-end justify-between gap-4 ${touchMode ? 'mb-36 sm:mb-40' : ''}`}>
            <div className="space-y-1">
              {snapshot.killFeed.slice(0, touchMode ? 2 : 3).map((entry) => (
                <div
                  key={entry.id}
                  className="px-2.5 py-1 rounded bg-[#081C2B]/80 border border-[#F4EFE6]/10 text-xs flex items-center gap-1.5"
                >
                  <span style={{ color: entry.killerColor }} className="font-semibold">
                    {entry.killerName}
                  </span>
                  <span className="text-[#F4EFE6]/55">
                    {entry.method === 'ram' ? 'rammed' : entry.method === 'storm' ? 'claimed' : 'sank'}
                  </span>
                  <span style={{ color: entry.victimColor }} className="font-semibold">
                    {entry.victimName}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-end gap-3 ml-auto">
              {status === 'disconnected' && (
                <div className="pointer-events-auto px-3.5 py-2 rounded-lg bg-[#7F1D1D]/90 border border-[#FCA5A5]/35 text-xs flex items-center gap-3">
                  <span>Connection lost.</span>
                  <button
                    type="button"
                    onClick={handleLeave}
                    className="font-semibold underline cursor-pointer"
                  >
                    Return to Title
                  </button>
                </div>
              )}

              {!touchMode && (
                <TacticalMinimap snapshot={snapshot} playerId={playerId} compact={false} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* MOBILE VIRTUAL THUMBSTICK & FIRE/DASH PAD */}
      {snapshot && isPlayingView && !paused && touchMode && (
        <MobileControls
          inputRef={mobileInputRef}
          dashCooldown={myShip?.dashCooldown ?? 0}
          autoFire={mobile.autoFire}
          onToggleAutoFire={mobile.toggleAutoFire}
          leftHanded={mobile.leftHanded}
          tiltEnabled={mobile.tiltEnabled}
          tiltVectorRef={mobile.tiltVectorRef}
          onRecenterTilt={mobile.recenterTilt}
        />
      )}

      {/* PAUSE MODAL */}
      {snapshot && paused && snapshot.phase !== 'MATCH_OVER' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#061520]/75">
          <div className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl bg-[#0B2234] border border-[#F4EFE6]/15 p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold text-[#F4EFE6]">Paused</h2>
            <p className="text-xs text-[#F4EFE6]/70 tabular-nums">
              Online battle continues while paused. Room {snapshot.roomId} · {pingMs} ms.
            </p>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="w-full min-h-[48px] py-2.5 px-4 rounded-lg bg-[#E63946] hover:bg-[#D62839] text-white text-sm font-bold transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => void (voice.inCall ? voice.toggleMicMute() : voice.joinCall())}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#123D3B] hover:bg-[#184F4C] border border-[#2A9D8F]/40 text-[#5EEAD4] text-sm font-semibold transition-colors cursor-pointer"
              >
                {!voice.inCall ? (
                  <>
                    <Phone className="w-4 h-4" />
                    <span>Join Voice Call</span>
                  </>
                ) : voice.micMuted ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Unmute Voice Mic</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Mute Voice Mic</span>
                  </>
                )}
              </button>
              {voice.inCall && (
                <button
                  type="button"
                  onClick={() => voice.leaveCall(true)}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#7F1D1D]/85 hover:bg-[#991B1B] border border-[#FCA5A5]/25 text-[#FEE2E2] text-sm font-semibold transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Hang Up Voice Call</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleMute}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#12334D] hover:bg-[#184263] border border-[#F4EFE6]/15 text-[#F4EFE6] text-sm font-semibold transition-colors cursor-pointer"
              >
                {muted ? 'Unmute Sound' : 'Mute Sound'}
              </button>
              <button
                type="button"
                onClick={() => setTouchMode((t) => !t)}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#12334D] hover:bg-[#184263] border border-[#F4EFE6]/15 text-[#F4EFE6] text-sm font-semibold transition-colors cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4" />
                <span>{touchMode ? 'Hide Touch Controls' : 'Show Touch Controls'}</span>
              </button>

              {/* Mobile Gameplay & Device Options */}
              {touchMode && (
                <div className="pt-2 border-t border-[#F4EFE6]/10 space-y-2">
                  <div className="text-xs font-semibold text-[#E9C46A]">Mobile Controls</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void mobile.toggleTilt()}
                      className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        mobile.tiltEnabled
                          ? 'bg-[#123D3B] border-[#2A9D8F] text-[#5EEAD4]'
                          : 'bg-[#071622] border-[#F4EFE6]/15 text-[#F4EFE6]/85'
                      }`}
                    >
                      <Compass className="w-4 h-4 shrink-0" />
                      <span>{mobile.tiltEnabled ? 'Tilt Steer On' : 'Tilt Steer Off'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={mobile.toggleHaptics}
                      className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        mobile.hapticsEnabled
                          ? 'bg-[#123D3B] border-[#2A9D8F] text-[#5EEAD4]'
                          : 'bg-[#071622] border-[#F4EFE6]/15 text-[#F4EFE6]/85'
                      }`}
                    >
                      <Vibrate className="w-4 h-4 shrink-0" />
                      <span>{mobile.hapticsEnabled ? 'Haptics On' : 'Haptics Off'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={mobile.toggleLeftHanded}
                      className="min-h-[44px] px-2.5 py-2 rounded-lg bg-[#071622] border border-[#F4EFE6]/15 text-[#F4EFE6]/85 text-xs font-semibold cursor-pointer"
                    >
                      {mobile.leftHanded ? 'Hand: Left' : 'Hand: Right'}
                    </button>
                    <button
                      type="button"
                      onClick={mobile.toggleAutoFire}
                      className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        mobile.autoFire
                          ? 'bg-[#123D3B] border-[#2A9D8F] text-[#5EEAD4]'
                          : 'bg-[#071622] border-[#F4EFE6]/15 text-[#F4EFE6]/85'
                      }`}
                    >
                      {mobile.autoFire ? 'Auto-Fire On' : 'Auto-Fire Off'}
                    </button>
                  </div>

                  {mobile.tiltEnabled && (
                    <button
                      type="button"
                      onClick={mobile.recenterTilt}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#12334D] border border-[#2A9D8F]/40 text-xs font-semibold text-[#5EEAD4] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Calibrate Neutral Tilt</span>
                    </button>
                  )}

                  {mobile.tiltError && (
                    <div className="text-[11px] text-[#FCA5A5]">{mobile.tiltError}</div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-[#F4EFE6]/75">Camera Zoom</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => mobile.setCameraZoom(mobile.cameraZoom - 0.1)}
                        aria-label="Zoom in"
                        className="min-w-[44px] min-h-[44px] rounded-lg bg-[#071622] border border-[#F4EFE6]/15 flex items-center justify-center text-[#F4EFE6] cursor-pointer"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-mono tabular-nums w-11 text-center text-[#E9C46A]">
                        {Math.round(mobile.cameraZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => mobile.setCameraZoom(mobile.cameraZoom + 0.1)}
                        aria-label="Zoom out"
                        className="min-w-[44px] min-h-[44px] rounded-lg bg-[#071622] border border-[#F4EFE6]/15 flex items-center justify-center text-[#F4EFE6] cursor-pointer"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {pwa.canFullscreen && (
                <button
                  type="button"
                  onClick={() => void pwa.toggleFullscreen()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#12334D] hover:bg-[#184263] border border-[#F4EFE6]/15 text-[#F4EFE6] text-sm font-semibold transition-colors cursor-pointer"
                >
                  {pwa.isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span>{pwa.isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}</span>
                </button>
              )}

              {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
                <button
                  type="button"
                  onClick={() => {
                    if (pwa.isInstallable) {
                      void pwa.install();
                    } else if (pwa.isIOS) {
                      setShowIOSGuide(true);
                    }
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#2A9D8F] hover:bg-[#238579] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{pwa.isInstallable ? 'Install Broadside App' : 'Add to Home Screen'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleLeave}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-transparent hover:bg-[#F4EFE6]/10 border border-[#F4EFE6]/15 text-[#F4EFE6]/80 text-sm font-semibold transition-colors cursor-pointer"
              >
                Leave Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MATCH OVER MODAL */}
      {snapshot && snapshot.phase === 'MATCH_OVER' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-4 bg-[#061520]/80">
          <div className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl bg-[#0B2234] border border-[#F4EFE6]/15 p-5 sm:p-6 space-y-5">
            <div className="text-center border-b border-[#F4EFE6]/10 pb-4">
              <div className="text-xs font-semibold text-[#E9C46A]">
                {snapshot.winnerId === playerId ? 'Fleet Victory' : 'Skirmish Complete'}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4EFE6] mt-1">
                {snapshot.winnerId === playerId
                  ? 'You Command the Sea'
                  : `${snapshot.winnerName ?? 'Winner'} Claims Victory`}
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-[#F4EFE6]/60 border-b border-[#F4EFE6]/10">
                    <th className="py-2 pr-3 font-semibold">#</th>
                    <th className="py-2 pr-3 font-semibold">Skipper</th>
                    <th className="py-2 px-3 font-semibold text-right">Sinks</th>
                    <th className="py-2 px-3 font-semibold text-right">Sunk</th>
                    <th className="py-2 pl-3 font-semibold text-right">Damage</th>
                  </tr>
                </thead>
                <tbody>
                  {rankedShips.map((s, idx) => (
                    <tr
                      key={s.id}
                      className={`border-b border-[#F4EFE6]/5 ${
                        s.id === playerId ? 'text-[#FEF08A] font-semibold' : 'text-[#F4EFE6]/90'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-xs shrink-0"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="truncate">{s.name}</span>
                          {s.isBot && <span className="text-xs text-[#F4EFE6]/50">(Bot)</span>}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.kills}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.deaths}</td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums">{s.damageDealt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleLeave}
                className="min-h-[48px] px-4 py-2.5 rounded-lg bg-transparent hover:bg-[#F4EFE6]/10 border border-[#F4EFE6]/15 text-sm font-semibold text-[#F4EFE6]/85 transition-colors cursor-pointer"
              >
                Leave Room
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  sendAction({ type: 'rematch' });
                }}
                className="min-h-[48px] flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E63946] hover:bg-[#D62839] text-white text-sm font-bold transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* iOS HOME SCREEN INSTALL GUIDE MODAL */}
      {showIOSGuide && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-[#061520]/80">
          <div className="w-full max-w-sm rounded-xl bg-[#0B2234] border border-[#E9C46A]/35 p-5 space-y-3">
            <h3 className="font-display text-lg font-bold text-[#F4EFE6]">
              Install Broadside on iPhone / iPad
            </h3>
            <p className="text-xs text-[#F4EFE6]/80 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in the Safari toolbar.<br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.<br />
              3. Launch Broadside from your home screen for fullscreen play.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] py-2 rounded-lg bg-[#2A9D8F] hover:bg-[#238579] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
