/**
 * Fullscreen3DModal — Full-screen interactive 3D simulation viewer.
 *
 * Used across the entire project (Playground, Decision Story, Futures,
 * Scenarios / Physics Lab TrajectoryPlayer) whenever the user taps a 3D
 * simulation or clicks "Full Screen". When `tiles` are provided (e.g. from
 * Futures), displays all 8 scenarios/futures as switchable tabs alongside
 * physics verdict & telemetry.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Viewport, type FocusCommand } from "@/scene/Viewport";
import { ASSET_FOCUS_PRESETS } from "@/scene/cameraPresets";
import { useAppStore } from "@/state/store";
import { assessGridDanger } from "@/utils/dangerAlert";
import { formatPhysicsReason, formatPlanActionOneLine } from "@/utils/storyNarrator";
import type { CandidatePlan, MicrogridState } from "@/models/contract";

interface Fullscreen3DModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Live mode reads WS ticks in useFrame inside Viewport */
  liveMode?: boolean;
  /** Snapshot state when inspecting a specific scenario/tile/trajectory frame */
  state?: MicrogridState | null;
  /** Optional all-8-futures list (Futures page): lets user switch between all 8 scenarios */
  tiles?: CandidatePlan[];
  activeTileId?: string | null;
  onSelectTileId?: (tileId: string) => void;
  simHourRender?: number;
}

export function Fullscreen3DModal({
  open,
  onClose,
  title,
  liveMode = false,
  state = null,
  tiles,
  activeTileId,
  onSelectTileId,
  simHourRender,
}: Fullscreen3DModalProps) {
  const liveState = useAppStore((s) => s.state);
  const appPlan = useAppStore((s) => s.plan);
  const activeApproval = useAppStore((s) => s.activeApproval);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 1200, h: 700 });
  const [focusCommand, setFocusCommand] = useState<FocusCommand | null>(null);
  const [activePreset, setActivePreset] = useState("town");
  const [browserFs, setBrowserFs] = useState(false);

  const activeTile = useMemo(() => {
    if (!tiles || tiles.length === 0) return null;
    return (
      tiles.find((t) => t.action_id === activeTileId) ??
      tiles[0] ??
      null
    );
  }, [tiles, activeTileId]);

  const effectiveState = useMemo(() => {
    if (activeTile) {
      if (activeTile.action_id === "LIVE") {
        return liveState ?? activeTile.final_state ?? state;
      }
      return activeTile.final_state ?? state;
    }
    return liveMode ? (liveState ?? state) : state;
  }, [activeTile, liveMode, liveState, state]);

  const danger = useMemo(
    () => assessGridDanger(effectiveState, appPlan, activeApproval),
    [effectiveState, appPlan, activeApproval],
  );

  // Escape key closes modal (when not intercepted by native browser fullscreen exit)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    const onFsChange = () => {
      setBrowserFs(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const el = canvasWrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, activeTile?.action_id]);

  if (!open) return null;

  const toggleBrowserFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      // fallback: modal already fills 100vw x 100vh
    }
  };

  const handleCameraPreset = (presetId: string) => {
    setActivePreset(presetId);
    setFocusCommand((prev) => ({
      presetId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const isTileVetoed = Boolean(
    activeTile && activeTile.action_id !== "LIVE" && activeTile.verdict === "vetoed",
  );
  const hotspot =
    activeTile && activeTile.action_id !== "LIVE"
      ? activeTile.worst_case_result?.peak_hotspot_c
      : effectiveState?.hotspot_c;

  const content = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Full screen 3D simulation"
      data-testid="fullscreen-3d-modal"
      className={`fixed inset-0 z-[90] flex flex-col bg-viewport-dark text-on-viewport-dark ${
        danger.isDanger
          ? danger.severity === "critical"
            ? "border-4 border-veto-red danger-pulse-border"
            : "border-4 border-signal-orange"
          : ""
      }`}
    >
      {/* Top Bar */}
      <header
        className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
          danger.isDanger
            ? "bg-veto-text/95 border-veto-red text-on-primary"
            : "bg-viewport-dark border-outline-strong/40 text-on-viewport-dark"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono text-mono-sm font-semibold uppercase tracking-wider">
            {activeTile ? `${activeTile.action_id} · ${formatPlanActionOneLine(activeTile)}` : title}
          </span>
          {danger.isDanger && (
            <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-veto-red text-on-primary font-semibold uppercase">
              {danger.headline}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {typeof document !== "undefined" &&
            typeof document.documentElement.requestFullscreen === "function" && (
              <button
                type="button"
                onClick={() => void toggleBrowserFullscreen()}
                className="px-3 py-1.5 rounded border border-outline-strong/60 bg-primary/40 hover:bg-primary/70 font-mono text-mono-xs uppercase"
              >
                {browserFs ? "Windowed" : "Native Fullscreen"}
              </button>
            )}
          <button
            type="button"
            data-testid="close-fullscreen-3d"
            onClick={() => {
              if (document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              }
              onClose();
            }}
            className="px-3.5 py-1.5 rounded bg-on-viewport-dark text-primary font-mono text-mono-xs font-semibold uppercase hover:opacity-90"
          >
            Exit Full Screen (Esc)
          </button>
        </div>
      </header>

      {/* Optional All-8-Scenarios Switcher Strip (when opened from Futures) */}
      {tiles && tiles.length > 0 && (
        <div
          data-testid="fullscreen-8-scenarios-bar"
          className="px-4 py-2 border-b border-outline-strong/30 bg-primary/80 flex items-center gap-2 overflow-x-auto shrink-0"
        >
          <span className="font-mono text-mono-xs text-outline-strong uppercase shrink-0 mr-1">
            ALL 8 FUTURES:
          </span>
          {tiles.slice(0, 8).map((t) => {
            const isActive = activeTile?.action_id === t.action_id;
            const isVeto = t.action_id !== "LIVE" && t.verdict === "vetoed";
            return (
              <button
                key={t.action_id}
                type="button"
                data-testid={`fs-tile-tab-${t.action_id}`}
                onClick={() => onSelectTileId?.(t.action_id)}
                className={`px-3 py-1.5 rounded border font-mono text-mono-xs whitespace-nowrap flex items-center gap-1.5 transition-colors duration-state-change ${
                  isActive
                    ? "bg-cobalt-blue text-on-cobalt-blue border-cobalt-blue font-semibold"
                    : isVeto
                    ? "bg-veto-bg/15 text-on-viewport-dark border-veto-red/70 hover:border-veto-red"
                    : "bg-viewport-dark text-on-viewport-dark border-outline-strong/50 hover:border-on-viewport-dark"
                }`}
              >
                <span>{t.action_id}</span>
                {t.action_id !== "LIVE" && (
                  <span>{isVeto ? "✕" : "✓"}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Camera Focus Chips */}
      <div className="px-4 py-2 border-b border-outline-strong/25 bg-viewport-dark flex items-center gap-1.5 flex-wrap shrink-0">
        <span className="font-mono text-mono-xs text-outline-strong uppercase mr-1">
          CAMERA:
        </span>
        {ASSET_FOCUS_PRESETS.filter((p) =>
          ["town", "transformer", "bess", "solar", "hospital", "ev", "tank", "substation", "homes"].includes(p.id),
        ).map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => handleCameraPreset(preset.id)}
            className={`px-2.5 py-1 rounded border font-mono text-mono-xs transition-colors duration-state-change ${
              activePreset === preset.id
                ? "bg-cobalt-blue text-on-cobalt-blue border-cobalt-blue font-semibold"
                : "bg-primary/40 border-outline-strong/40 text-on-viewport-dark hover:border-on-viewport-dark"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Main 3D Viewport Area */}
      <div ref={canvasWrapRef} className="relative flex-1 min-h-0 overflow-hidden">
        <Viewport
          index={activeTile ? tiles?.indexOf(activeTile) ?? 0 : 7}
          tileId={activeTile ? activeTile.action_id : "LIVE"}
          state={effectiveState}
          selected={false}
          isVetoed={isTileVetoed}
          verdict={activeTile?.verdict ?? effectiveState?.verdict}
          tile={activeTile ?? undefined}
          worstCaseHotspot={hotspot}
          simHourRender={simHourRender}
          tileWidth={size.w}
          tileHeight={size.h}
          liveMode={liveMode && (!activeTile || activeTile.action_id === "LIVE")}
          focusCommand={focusCommand}
        />

        {/* Bottom Telemetry / Selected Future Physics Strip */}
        {effectiveState && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="rounded border border-outline-strong/60 bg-viewport-dark/90 px-3 py-2 font-mono text-mono-xs text-on-viewport-dark flex flex-wrap items-center gap-4 tabular-nums">
              <span>Hotspot: {effectiveState.hotspot_c.toFixed(1)} °C</span>
              <span>Solar: {effectiveState.solar_kw.toFixed(0)} kW</span>
              <span>Demand: {effectiveState.bus_demand_kw.toFixed(0)} kW</span>
              <span>BESS: {effectiveState.bess_kw.toFixed(0)} kW ({Math.round(effectiveState.bess_soc * 100)}%)</span>
              <span>Tank: {effectiveState.tank_m.toFixed(2)} m</span>
              <span>Line B/C: {effectiveState.line_b_pu.toFixed(2)} / {effectiveState.line_c_pu.toFixed(2)} pu</span>
            </div>
            {activeTile && activeTile.action_id !== "LIVE" && (
              <div
                className={`rounded border px-3 py-2 font-mono text-mono-xs font-semibold ${
                  isTileVetoed
                    ? "bg-veto-bg text-veto-text border-veto-red"
                    : "bg-approved-bg text-approved-text border-approved-green"
                }`}
              >
                {formatPhysicsReason(activeTile)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
}
