import { useCallback, useEffect, useRef, useState } from 'react';
import { GameFxEvent } from './src__shared__gameTypes.ts';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === '1') return true;
    if (val === '0') return false;
  } catch {
    // ignore storage access issues
  }
  return fallback;
}

function readNumPref(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  } catch {
    // ignore
  }
  return fallback;
}

export function useMobileFeatures(activeMatch: boolean) {
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(() =>
    readBoolPref('broadside_haptics', true)
  );
  const [autoFire, setAutoFire] = useState<boolean>(() =>
    readBoolPref('broadside_autofire', false)
  );
  const [leftHanded, setLeftHanded] = useState<boolean>(() =>
    readBoolPref('broadside_lefthanded', false)
  );
  const [cameraZoom, setCameraZoomState] = useState<number>(() =>
    Math.min(1.45, Math.max(0.75, readNumPref('broadside_camzoom', 1.0)))
  );
  const [tiltEnabled, setTiltEnabled] = useState<boolean>(false);
  const [tiltError, setTiltError] = useState<string | null>(null);

  const hapticsRef = useRef(hapticsEnabled);
  hapticsRef.current = hapticsEnabled;

  // Live tilt vector (-1..1 on x and y), readable at 30Hz without causing React re-renders
  const tiltVectorRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const tiltOriginRef = useRef<{ beta: number; gamma: number } | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const tiltSupported =
    typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;

  const hapticsSupported =
    typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  const setCameraZoom = useCallback((val: number) => {
    const clamped = Math.round(Math.min(1.45, Math.max(0.75, val)) * 100) / 100;
    setCameraZoomState(clamped);
    try {
      localStorage.setItem('broadside_camzoom', String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const toggleHaptics = useCallback(() => {
    setHapticsEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('broadside_haptics', next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next && typeof navigator.vibrate === 'function') {
        navigator.vibrate(15);
      }
      return next;
    });
  }, []);

  const toggleAutoFire = useCallback(() => {
    setAutoFire((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('broadside_autofire', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleLeftHanded = useCallback(() => {
    setLeftHanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('broadside_lefthanded', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const pulseHaptic = useCallback((pattern: number | number[]) => {
    if (!hapticsRef.current) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // ignore unsupported vibration errors
      }
    }
  }, []);

  const triggerFxHaptics = useCallback(
    (playerId: string | null, events: GameFxEvent[]) => {
      if (!playerId || !hapticsRef.current) return;
      for (const ev of events) {
        if (ev.type === 'shot' && ev.ownerId === playerId) {
          pulseHaptic(ev.heavy ? 24 : 12);
        } else if (ev.type === 'hit' && ev.targetId === playerId) {
          pulseHaptic(ev.heavy ? [30, 20, 30] : 24);
        } else if (ev.type === 'hit' && ev.attackerId === playerId) {
          pulseHaptic(14);
        } else if (ev.type === 'dash' && ev.ownerId === playerId) {
          pulseHaptic(18);
        } else if (ev.type === 'pickup' && ev.ownerId === playerId) {
          pulseHaptic([14, 24, 18]);
        } else if (ev.type === 'sink' && (ev.victimId === playerId || ev.killerId === playerId)) {
          pulseHaptic([45, 30, 75]);
        }
      }
    },
    [pulseHaptic]
  );

  const recenterTilt = useCallback(() => {
    tiltOriginRef.current = null;
    tiltVectorRef.current = { x: 0, y: 0 };
    pulseHaptic(15);
  }, [pulseHaptic]);

  const toggleTilt = useCallback(async () => {
    setTiltError(null);
    if (tiltEnabled) {
      setTiltEnabled(false);
      tiltVectorRef.current = { x: 0, y: 0 };
      tiltOriginRef.current = null;
      return;
    }
    if (!tiltSupported) {
      setTiltError('Tilt sensors are not supported on this device');
      return;
    }

    const Doe = window.DeviceOrientationEvent as unknown as
      | DeviceOrientationEventWithPermission
      | undefined;
    if (Doe && typeof Doe.requestPermission === 'function') {
      try {
        const perm = await Doe.requestPermission();
        if (perm !== 'granted') {
          setTiltError('Motion sensor permission was declined');
          return;
        }
      } catch {
        setTiltError('Could not access motion sensors');
        return;
      }
    }

    tiltOriginRef.current = null;
    setTiltEnabled(true);
    pulseHaptic(15);
  }, [pulseHaptic, tiltEnabled, tiltSupported]);

  // Listen to device orientation when tilt steer is active
  useEffect(() => {
    if (!tiltEnabled) {
      tiltVectorRef.current = { x: 0, y: 0 };
      return;
    }

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      if (!tiltOriginRef.current) {
        tiltOriginRef.current = { beta: e.beta, gamma: e.gamma };
      }

      // Account for landscape vs portrait screen orientation
      const angle = window.screen?.orientation?.angle ?? 0;
      const dGamma = e.gamma - tiltOriginRef.current.gamma;
      const dBeta = e.beta - tiltOriginRef.current.beta;

      let rawX = dGamma;
      let rawY = dBeta;
      if (angle === 90) {
        rawX = dBeta;
        rawY = -dGamma;
      } else if (angle === -90 || angle === 270) {
        rawX = -dBeta;
        rawY = dGamma;
      }

      const maxTiltDeg = 24;
      const deadzoneDeg = 3.5;

      const mapAxis = (deg: number) => {
        if (Math.abs(deg) <= deadzoneDeg) return 0;
        const sign = Math.sign(deg);
        const norm = (Math.abs(deg) - deadzoneDeg) / (maxTiltDeg - deadzoneDeg);
        return sign * Math.min(1, norm);
      };

      tiltVectorRef.current = {
        x: mapAxis(rawX),
        y: mapAxis(rawY),
      };
    };

    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [tiltEnabled]);

  // Keep phone screen awake during live matches via Wake Lock API
  useEffect(() => {
    let cancelled = false;

    const acquire = async () => {
      if (!activeMatch) return;
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (!nav.wakeLock) return;
      try {
        const lock = await nav.wakeLock.request('screen');
        if (cancelled) {
          await lock.release().catch(() => {});
        } else {
          wakeLockRef.current = lock;
        }
      } catch {
        // Ignore if battery saver or browser blocks wake lock
      }
    };

    const release = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
    };

    if (activeMatch) {
      void acquire();
    } else {
      void release();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && activeMatch) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void release();
    };
  }, [activeMatch]);

  const shareInvite = useCallback(async (roomCode: string): Promise<'shared' | 'copied' | 'failed'> => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    const shareUrl = url.toString();

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Join my Broadside Naval Skirmish (${roomCode})`,
          text: `Sail into Room ${roomCode} and battle me on Broadside!`,
          url: shareUrl,
        });
        return 'shared';
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          return 'failed';
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      return 'copied';
    } catch {
      return 'failed';
    }
  }, []);

  return {
    hapticsSupported,
    hapticsEnabled,
    toggleHaptics,
    triggerFxHaptics,
    pulseHaptic,
    tiltSupported,
    tiltEnabled,
    tiltError,
    tiltVectorRef,
    toggleTilt,
    recenterTilt,
    autoFire,
    toggleAutoFire,
    leftHanded,
    toggleLeftHanded,
    cameraZoom,
    setCameraZoom,
    shareInvite,
  };
}
