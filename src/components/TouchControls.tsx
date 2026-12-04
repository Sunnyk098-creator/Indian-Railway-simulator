import React, { useRef, useState } from 'react';
import { CameraViewMode } from '../sim/types';

interface TouchControlsProps {
  mode: Exclude<CameraViewMode, 'preview'>;
  onMove: (x: number, y: number) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onInspectZoom?: (deltaDist: number) => void;
  onPointerInteractStart?: (
    clientX: number,
    clientY: number
  ) => 'throttle' | 'brake' | 'horn' | 'tap' | null;
  onPointerInteractDrag?: (totalDeltaY: number) => void;
  onPointerInteractEnd?: () => void;
}

const JOYSTICK_RADIUS = 46;

export const TouchControls: React.FC<TouchControlsProps> = ({
  mode,
  onMove,
  onLookDelta,
  onInspectZoom,
  onPointerInteractStart,
  onPointerInteractDrag,
  onPointerInteractEnd,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookPointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const prevPinchDist = useRef<number | null>(null);
  const controlPointer = useRef<{
    id: number;
    startY: number;
    kind: 'throttle' | 'brake' | 'horn' | 'tap';
  } | null>(null);

  const canWalk = mode === 'walking' || mode === 'coach';

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canWalk) return;
    e.stopPropagation();
    if (joyPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    joyCenter.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    joyPointerId.current = e.pointerId;
    updateJoystick(e.clientX, e.clientY);
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const dx = clientX - joyCenter.current.x;
    const dy = clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, JOYSTICK_RADIUS);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 0.001 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0.001 ? Math.sin(angle) * clamped : 0;

    setKnob({ x: kx, y: ky, active: true });
    onMove(kx / JOYSTICK_RADIUS, -ky / JOYSTICK_RADIUS);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== joyPointerId.current) return;
    e.stopPropagation();
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== joyPointerId.current) return;
    e.stopPropagation();
    joyPointerId.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  };

  const handleSurfaceDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);

    if (mode === 'cabin' && onPointerInteractStart && !controlPointer.current) {
      const hitKind = onPointerInteractStart(e.clientX, e.clientY);
      if (hitKind) {
        controlPointer.current = {
          id: e.pointerId,
          startY: e.clientY,
          kind: hitKind,
        };
        return;
      }
    }

    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lookPointers.current.size < 2) {
      prevPinchDist.current = null;
    }
  };

  const handleSurfaceMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (controlPointer.current && controlPointer.current.id === e.pointerId) {
      if (
        controlPointer.current.kind === 'throttle' ||
        controlPointer.current.kind === 'brake'
      ) {
        onPointerInteractDrag?.(e.clientY - controlPointer.current.startY);
      }
      return;
    }

    const prev = lookPointers.current.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    lookPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const canPinchZoom =
      mode === 'inspect' ||
      mode === 'front' ||
      mode === 'rear' ||
      mode === 'side' ||
      mode === 'cabin';

    if (canPinchZoom && lookPointers.current.size === 2 && onInspectZoom) {
      const pts = Array.from(lookPointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (prevPinchDist.current !== null) {
        const deltaDist = (prevPinchDist.current - dist) * 0.04;
        onInspectZoom(deltaDist);
      }
      prevPinchDist.current = dist;
      return;
    }

    onLookDelta(dx, dy);
  };

  const handleSurfaceUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (controlPointer.current && controlPointer.current.id === e.pointerId) {
      controlPointer.current = null;
      onPointerInteractEnd?.();
      return;
    }
    lookPointers.current.delete(e.pointerId);
    if (lookPointers.current.size < 2) {
      prevPinchDist.current = null;
    }
  };

  return (
    <div className="absolute inset-0 z-10 pointer-events-none">
      {/* Full-viewport Camera Look / Orbit / Direct 3D Cabin Raycast Surface */}
      <div
        aria-label={
          mode === 'cabin'
            ? 'Cabin look and 3D control surface'
            : mode === 'inspect'
            ? 'Train inspection orbit surface'
            : 'Camera look area'
        }
        className="absolute inset-0 pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={handleSurfaceDown}
        onPointerMove={handleSurfaceMove}
        onPointerUp={handleSurfaceUp}
        onPointerCancel={handleSurfaceUp}
      />

      {/* Left Virtual Walking Joystick (Walking & Coach modes) */}
      {canWalk && (
        <div
          aria-label="Walking joystick"
          onPointerDown={handleJoyDown}
          onPointerMove={handleJoyMove}
          onPointerUp={handleJoyUp}
          onPointerCancel={handleJoyUp}
          className="absolute bottom-6 left-6 w-32 h-32 rounded-full pointer-events-auto flex items-center justify-center border border-white/25 bg-[#0f1419]/50 touch-none"
        >
          <div className="w-20 h-20 rounded-full border border-white/15 flex items-center justify-center">
            <div
              style={{
                transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
              }}
              className={`w-12 h-12 rounded-full border transition-colors ${
                knob.active
                  ? 'bg-amber-500/90 border-amber-200 shadow-lg'
                  : 'bg-white/25 border-white/40'
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
