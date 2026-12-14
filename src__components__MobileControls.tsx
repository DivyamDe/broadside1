import React, { useEffect, useRef, useState } from 'react';
import { Compass, Crosshair, Flame, RotateCcw, Wind } from 'lucide-react';

export interface MobileInputState {
  moveX: number;
  moveY: number;
  aimAngle: number | null;
  fire: boolean;
  dashQueued: boolean;
}

interface MobileControlsProps {
  inputRef: React.MutableRefObject<MobileInputState>;
  dashCooldown: number;
  autoFire: boolean;
  onToggleAutoFire: () => void;
  leftHanded: boolean;
  tiltEnabled: boolean;
  tiltVectorRef: React.MutableRefObject<{ x: number; y: number }>;
  onRecenterTilt: () => void;
}

export function MobileControls({
  inputRef,
  dashCooldown,
  autoFire,
  onToggleAutoFire,
  leftHanded,
  tiltEnabled,
  tiltVectorRef,
  onRecenterTilt,
}: MobileControlsProps) {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const [stickActive, setStickActive] = useState(false);
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const firePadRef = useRef<HTMLButtonElement | null>(null);
  const firePointerId = useRef<number | null>(null);
  const [fireActive, setFireActive] = useState(false);
  const [fireOffset, setFireOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [manualAimDeg, setManualAimDeg] = useState<number | null>(null);

  const tiltDotRef = useRef<HTMLDivElement | null>(null);

  const maxRadius = 44;

  // Animate tilt gauge indicator cleanly via RAF without React re-renders
  useEffect(() => {
    if (!tiltEnabled) return;
    let rafId = 0;
    const tick = () => {
      if (tiltDotRef.current) {
        const { x, y } = tiltVectorRef.current;
        tiltDotRef.current.style.transform = `translate3d(${Math.round(x * 28)}px, ${Math.round(y * 28)}px, 0)`;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [tiltEnabled, tiltVectorRef]);

  const updateStick = (clientX: number, clientY: number) => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setStickOffset({ x: dx, y: dy });

    const norm = Math.min(1, dist / maxRadius);
    if (norm < 0.14) {
      inputRef.current.moveX = 0;
      inputRef.current.moveY = 0;
    } else {
      inputRef.current.moveX = dx / maxRadius;
      inputRef.current.moveY = dy / maxRadius;
    }
  };

  const resetStick = () => {
    stickPointerId.current = null;
    setStickActive(false);
    setStickOffset({ x: 0, y: 0 });
    inputRef.current.moveX = 0;
    inputRef.current.moveY = 0;
  };

  const updateFirePad = (clientX: number, clientY: number) => {
    const el = firePadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const limit = 34;
    if (dist > limit) {
      dx = (dx / dist) * limit;
      dy = (dy / dist) * limit;
    }
    setFireOffset({ x: dx, y: dy });
    if (dist > 14) {
      const ang = Math.atan2(dy, dx);
      inputRef.current.aimAngle = ang;
      setManualAimDeg((ang * 180) / Math.PI);
    } else {
      inputRef.current.aimAngle = null; // Auto-aim nearest visible enemy
      setManualAimDeg(null);
    }
  };

  const resetFire = () => {
    firePointerId.current = null;
    setFireActive(false);
    setFireOffset({ x: 0, y: 0 });
    setManualAimDeg(null);
    inputRef.current.fire = false;
    inputRef.current.aimAngle = null;
  };

  return (
    <div
      className={`safe-area-controls absolute inset-x-0 bottom-0 z-20 flex items-end justify-between pointer-events-none select-none ${
        leftHanded ? 'flex-row-reverse' : 'flex-row'
      }`}
    >
      {/* Steering Zone: Virtual Thumbstick or Gyro Tilt Compass */}
      {!tiltEnabled ? (
        <div
          ref={stickRef}
          onPointerDown={(e) => {
            e.preventDefault();
            stickPointerId.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            setStickActive(true);
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (stickPointerId.current === e.pointerId) {
              updateStick(e.clientX, e.clientY);
            }
          }}
          onPointerUp={(e) => {
            if (stickPointerId.current === e.pointerId) resetStick();
          }}
          onPointerCancel={(e) => {
            if (stickPointerId.current === e.pointerId) resetStick();
          }}
          style={{ touchAction: 'none' }}
          className={`pointer-events-auto relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-[#081C2B]/70 border-2 flex items-center justify-center transition-colors ${
            stickActive ? 'border-[#E9C46A]' : 'border-[#F4EFE6]/25'
          }`}
          aria-label="Move joystick"
        >
          {/* Subtle compass crosshairs */}
          <div className="absolute inset-4 rounded-full border border-[#F4EFE6]/10 pointer-events-none" />
          <div className="absolute w-px h-full bg-[#F4EFE6]/10 pointer-events-none" />
          <div className="absolute h-px w-full bg-[#F4EFE6]/10 pointer-events-none" />
          <div
            style={{
              transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
            }}
            className="w-12 h-12 rounded-full bg-[#F4A261] border-2 border-[#FEF3C7] shadow-md"
          />
        </div>
      ) : (
        <div className="pointer-events-auto flex flex-col items-center gap-2">
          <div
            className="relative w-24 h-24 rounded-full bg-[#081C2B]/80 border-2 border-[#2A9D8F] flex items-center justify-center"
            aria-label="Tilt steering gauge"
          >
            <Compass className="w-5 h-5 text-[#2A9D8F]/35 pointer-events-none" />
            <div
              ref={tiltDotRef}
              className="absolute w-7 h-7 rounded-full bg-[#5EEAD4] border-2 border-white shadow"
            />
          </div>
          <button
            type="button"
            onClick={onRecenterTilt}
            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#081C2B]/90 border border-[#2A9D8F]/50 text-[11px] font-bold text-[#5EEAD4] flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Zero Tilt</span>
          </button>
        </div>
      )}

      {/* Combat Zone: Auto-Fire + Dash + Aim/Fire Pad */}
      <div
        className={`pointer-events-auto flex items-end gap-3 ${
          leftHanded ? 'flex-row-reverse' : 'flex-row'
        }`}
        style={{ touchAction: 'none' }}
      >
        <div className="flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleAutoFire}
            aria-label={autoFire ? 'Disable auto fire' : 'Enable auto fire'}
            className={`min-w-[56px] min-h-[44px] px-2.5 py-1.5 rounded-lg border flex flex-col items-center justify-center text-[10px] font-bold transition-colors cursor-pointer ${
              autoFire
                ? 'bg-[#F4A261] border-[#FEF3C7] text-[#081C2B]'
                : 'bg-[#081C2B]/85 border-[#F4EFE6]/25 text-[#F4EFE6]/80'
            }`}
          >
            <Flame className="w-4 h-4" />
            <span className="leading-none mt-0.5">{autoFire ? 'Auto On' : 'Auto'}</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              inputRef.current.dashQueued = true;
            }}
            className={`w-14 h-14 min-w-[56px] min-h-[56px] rounded-full border-2 flex flex-col items-center justify-center text-[11px] font-bold transition-transform active:scale-95 ${
              dashCooldown <= 0
                ? 'bg-[#2A9D8F]/90 border-[#A8E6CF] text-white'
                : 'bg-[#081C2B]/80 border-[#F4EFE6]/25 text-[#F4EFE6]/70'
            }`}
            aria-label="Dash boost"
          >
            <Wind className="w-5 h-5" />
            <span className="tabular-nums leading-none mt-0.5">
              {dashCooldown <= 0 ? 'Dash' : `${dashCooldown.toFixed(1)}s`}
            </span>
          </button>
        </div>

        <div className="relative flex items-center justify-center">
          {manualAimDeg !== null && (
            <div
              style={{ transform: `rotate(${manualAimDeg}deg)` }}
              className="absolute inset-0 pointer-events-none flex items-center justify-end"
            >
              <div className="w-3.5 h-3.5 -mr-2.5 rotate-45 border-t-2 border-r-2 border-[#FEF08A]" />
            </div>
          )}
          <button
            ref={firePadRef}
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              firePointerId.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              setFireActive(true);
              inputRef.current.fire = true;
              updateFirePad(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (firePointerId.current === e.pointerId) {
                updateFirePad(e.clientX, e.clientY);
              }
            }}
            onPointerUp={(e) => {
              if (firePointerId.current === e.pointerId) resetFire();
            }}
            onPointerCancel={(e) => {
              if (firePointerId.current === e.pointerId) resetFire();
            }}
            style={{
              transform: `translate3d(${fireOffset.x * 0.38}px, ${fireOffset.y * 0.38}px, 0)`,
              touchAction: 'none',
            }}
            className={`w-21 h-21 min-w-[84px] min-h-[84px] rounded-full border-2 flex flex-col items-center justify-center text-xs font-bold transition-colors ${
              fireActive || autoFire
                ? 'bg-[#D62839] border-[#FEF08A] text-white'
                : 'bg-[#E63946]/90 border-[#FFB4A2] text-white'
            }`}
            aria-label="Fire cannon"
          >
            <Crosshair className="w-6 h-6" />
            <span className="mt-0.5">{manualAimDeg !== null ? 'Aim' : 'Fire'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
