/**
 * LiveScene — live 3D town scene inside Playground and Decision Story.
 *
 * Does NOT subscribe to 1 Hz state ticks — only checks whether initial state
 * exists (`hasState` boolean), so <Viewport> and <Canvas> render once and never
 * reset camera/controls on WebSocket ticks.
 *
 * Supports tapping on the 3D simulation to surface/trigger Full Screen mode,
 * and shows a subtle Danger Theme pulse border during emergencies.
 */

import { useEffect, useRef, useState } from "react";
import { Viewport, type FocusCommand } from "@/scene/Viewport";
import { Fullscreen3DModal } from "@/components/Fullscreen3DModal";
import { useAppStore } from "@/state/store";
import { assessGridDanger } from "@/utils/dangerAlert";

function LiveSceneDangerFrame() {
  const liveState = useAppStore((s) => s.state);
  const activeApproval = useAppStore((s) => s.activeApproval);
  const appPlan = useAppStore((s) => s.plan);
  const danger = assessGridDanger(liveState, appPlan, activeApproval);

  if (!danger.isDanger) return null;
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-10 ${
        danger.severity === "critical"
          ? "border-2 border-veto-red danger-pulse-border"
          : "border-2 border-signal-orange"
      }`}
    />
  );
}

export function LiveScene() {
  const hasState = useAppStore((s) => s.state !== null);
  const cameraFocusRequest = useAppStore((s) => s.cameraFocusRequest);
  const initialStateRef = useRef(useAppStore.getState().state);
  if (hasState && !initialStateRef.current) {
    initialStateRef.current = useAppStore.getState().state;
  }

  const containerRef = useRef<HTMLDivElement>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [focusCommand, setFocusCommand] = useState<FocusCommand | null>(null);
  const [tapMenuVisible, setTapMenuVisible] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  useEffect(() => {
    if (!cameraFocusRequest) return;
    setFocusCommand((prev) => ({
      presetId: cameraFocusRequest.presetId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, [cameraFocusRequest]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize((prev) =>
          prev.w === Math.round(rect.width) && prev.h === Math.round(rect.height)
            ? prev
            : { w: Math.round(rect.width), h: Math.round(rect.height) },
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!tapMenuVisible) return;
    const timer = window.setTimeout(() => setTapMenuVisible(false), 4500);
    return () => window.clearTimeout(timer);
  }, [tapMenuVisible]);

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => {
        pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const start = pointerDownPosRef.current;
        pointerDownPosRef.current = null;
        if (!start) return;
        const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
        if (dist < 6 && hasState) {
          setTapMenuVisible(true);
        }
      }}
      className="relative w-full h-full bg-viewport-dark overflow-hidden"
    >
      {hasState ? (
        <>
          <Viewport
            index={7}
            tileId="LIVE"
            state={initialStateRef.current}
            selected={false}
            isVetoed={false}
            verdict="approved"
            tileWidth={size.w}
            tileHeight={size.h}
            liveMode={true}
            focusCommand={focusCommand}
          />

          <LiveSceneDangerFrame />

          {/* Always-available Full Screen button + tap-activated prompt */}
          <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
            {tapMenuVisible && (
              <span className="font-mono text-[11px] px-2.5 py-1 rounded bg-viewport-dark/90 border border-outline-strong/60 text-on-viewport-dark">
                3D Simulation Ready
              </span>
            )}
            <button
              type="button"
              data-testid="live-scene-fullscreen-btn"
              onClick={(e) => {
                e.stopPropagation();
                setFullscreenOpen(true);
              }}
              className="px-3 py-1.5 rounded border border-outline-strong/70 bg-viewport-dark/90 hover:bg-cobalt-blue hover:border-cobalt-blue hover:text-on-cobalt-blue text-on-viewport-dark font-mono text-mono-xs uppercase font-semibold transition-colors duration-state-change"
              title="Open 3D simulation in Full Screen"
            >
              ⤢ Full Screen
            </button>
          </div>

          {fullscreenOpen && (
            <Fullscreen3DModal
              open={fullscreenOpen}
              onClose={() => setFullscreenOpen(false)}
              title="Live 3D Microgrid Digital Twin"
              liveMode={true}
            />
          )}
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6">
          <div className="w-8 h-8 rounded-full border-2 border-cobalt-blue border-t-transparent animate-spin" />
          <span className="text-sm font-mono text-muted uppercase">
            Connecting to live microgrid telemetry…
          </span>
        </div>
      )}
    </div>
  );
}
