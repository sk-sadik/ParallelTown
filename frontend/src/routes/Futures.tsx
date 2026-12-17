/**
 * Futures route — 4x2 Candidate Plan Matrix matching Stitch 05_futures.
 *
 * Preserves <ViewportGrid tiles={tiles} />, real /plan tiles (plan_A..plan_G + LIVE),
 * and empty state ([data-testid="futures-empty"]).
 * Tapping any 3D model opens the interactive Full Screen 8-Futures viewer
 * where all 8 scenarios can be switched and inspected in 3D.
 */

import { useState } from "react";
import { api } from "@/api/client";
import { useFlowStore } from "@/state/flowStore";
import { useAppStore } from "@/state/store";
import { ViewportGrid } from "@/scene/ViewportGrid";
import { Fullscreen3DModal } from "@/components/Fullscreen3DModal";
import { explainVeto, formatScenarioName } from "@/utils/terminology";
import type { CandidatePlan } from "@/models/contract";

const FUTURES_PRESETS: { id: string; label: string }[] = [
  { id: "storm", label: "Storm (8 Futures)" },
  { id: "heatwave", label: "Heatwave (8 Futures)" },
  { id: "blackout", label: "Blackout (8 Futures)" },
  { id: "line_b_fault", label: "Line B Fault (8 Futures)" },
  { id: "baseline", label: "Baseline (8 Futures)" },
];

function formatParams(tile: CandidatePlan): string[] {
  const p = tile.parameters;
  if (!p) return [];
  const items: string[] = [];
  if (p.bess_kw !== 0) items.push(`BESS ${p.bess_kw > 0 ? "+" : ""}${p.bess_kw} kW`);
  if (p.ev_throttle_pct > 0) items.push(`EV ${(p.ev_throttle_pct * 100).toFixed(0)}%`);
  if (p.cold_storage_curtailed) items.push("Cold storage curtailed");
  if (p.pump_pct < 1) items.push(`Pump ${(p.pump_pct * 100).toFixed(0)}%`);
  if (p.homes_curtail_pct > 0) items.push(`Homes ${(p.homes_curtail_pct * 100).toFixed(0)}%`);
  if (p.school_curtail_pct > 0) items.push(`School ${(p.school_curtail_pct * 100).toFixed(0)}%`);
  if (p.reroute_to_line_c) items.push("Reroute Line C");
  if (items.length === 0) items.push("Do nothing");
  return items;
}

export function Futures() {
  const flowPlan = useFlowStore((s) => s.plan);
  const { appPlan, selectedTileId, setSelectedTile, setState, setPlan } =
    useAppStore((s) => ({
      appPlan: s.plan,
      selectedTileId: s.selectedTileId,
      setSelectedTile: s.setSelectedTile,
      setState: s.setState,
      setPlan: s.setPlan,
    }));

  const [filter, setFilter] = useState<"all" | "approved" | "vetoed">("all");
  const [fullscreenTileId, setFullscreenTileId] = useState<string | null>(null);
  const [loadingPreset, setLoadingPreset] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const plan = flowPlan ?? appPlan;
  const tiles = plan?.tiles ?? [];

  const approvedCount = tiles.filter(
    (t) => t.action_id === "LIVE" || t.verdict === "approved",
  ).length;
  const vetoedCount = tiles.filter(
    (t) => t.action_id !== "LIVE" && t.verdict === "vetoed",
  ).length;

  const filteredTiles = tiles.filter((t) => {
    if (filter === "all") return true;
    if (filter === "approved") return t.action_id === "LIVE" || t.verdict === "approved";
    return t.action_id !== "LIVE" && t.verdict === "vetoed";
  });

  const handleLoadPreset = async (scenarioId: string) => {
    if (loadingPreset) return;
    setLoadingPreset(scenarioId);
    setLoadError(null);
    try {
      const fresh = await api.postReset({
        scenario_id: scenarioId,
        start_hour: scenarioId === "storm" ? 17.13 : 16.5,
        seed: 42,
      });
      setState(fresh);
      const nextPlan = await api.postPlan({ horizon_min: 15, max_candidates: 150 });
      setPlan(nextPlan);
      useFlowStore.getState().setThinking(nextPlan, fresh.timestamp_sim_min ?? 0);
      if (nextPlan.selected_action_id) {
        setSelectedTile(nextPlan.selected_action_id);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load 8 futures",
      );
    } finally {
      setLoadingPreset(null);
    }
  };

  return (
    <div className="p-6 h-full overflow-y-auto bg-surface-canvas flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between border-b border-outline pb-4 gap-3">
        <div>
          <h1 className="font-mono text-mono-lg font-semibold text-on-surface uppercase">
            Candidate Futures (Plan Comparison)
          </h1>
          <p className="font-body text-[16px] text-muted mt-0.5">
            {plan && tiles.length > 0
              ? `${formatScenarioName(plan.scenario_id)} · ${plan.total_candidates_evaluated} options simulated · ${plan.compute_ms.toFixed(0)} ms · Tap any 3D model to inspect all 8 futures in Full Screen.`
              : "Lexicographic ranking across 7 tested action plans + LIVE state."}
          </p>
        </div>

        {tiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="futures-open-fullscreen"
              onClick={() =>
                setFullscreenTileId(
                  selectedTileId ?? plan?.selected_action_id ?? tiles[0]?.action_id ?? "plan_A",
                )
              }
              className="px-3.5 py-1.5 rounded bg-primary text-on-primary font-mono text-mono-xs font-semibold uppercase hover:opacity-90"
            >
              ⤢ Full Screen (All 8 Futures)
            </button>
            <div className="flex items-center border border-outline rounded bg-surface divide-x divide-outline font-mono text-mono-xs">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`px-3.5 py-1.5 transition-colors duration-state-change ${
                  filter === "all"
                    ? "bg-cobalt-blue text-on-cobalt-blue font-semibold"
                    : "text-muted hover:text-on-surface"
                }`}
              >
                All ({tiles.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter("approved")}
                className={`px-3.5 py-1.5 transition-colors duration-state-change ${
                  filter === "approved"
                    ? "bg-cobalt-blue text-on-cobalt-blue font-semibold"
                    : "text-muted hover:text-on-surface"
                }`}
              >
                Approved ({approvedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter("vetoed")}
                className={`px-3.5 py-1.5 transition-colors duration-state-change ${
                  filter === "vetoed"
                    ? "bg-cobalt-blue text-on-cobalt-blue font-semibold"
                    : "text-muted hover:text-on-surface"
                }`}
              >
                Vetoed ({vetoedCount})
              </button>
            </div>
          </div>
        )}
      </header>

      {tiles.length === 0 ? (
        <div
          data-testid="futures-empty"
          className="bg-surface border border-outline rounded p-8 flex flex-col items-center justify-center text-center gap-4"
        >
          <div className="font-mono text-mono-sm font-semibold text-on-surface uppercase">
            EMPTY STATE // NO SIMULATED PLANS YET
          </div>
          <p className="font-body text-[16px] text-muted max-w-xl">
            Run an event from Playground or pick a scenario below to generate and compare all 8 simulated 3D futures (plan_A–plan_G + LIVE).
          </p>
          {loadError && (
            <div className="p-3 rounded bg-veto-bg border border-veto-red text-veto-text font-mono text-mono-xs">
              {loadError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {FUTURES_PRESETS.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                disabled={loadingPreset !== null}
                onClick={() => void handleLoadPreset(p.id)}
                className={`px-4 py-2 rounded font-mono text-mono-xs font-semibold uppercase transition-colors duration-state-change disabled:opacity-50 ${
                  idx === 0
                    ? "bg-primary text-on-primary"
                    : "bg-surface-canvas text-on-surface border border-outline hover:border-primary"
                }`}
              >
                {loadingPreset === p.id ? "Simulating…" : p.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-body text-[16px] text-muted">
              Comparing 7 simulated control strategies alongside{" "}
              <span className="font-mono text-on-surface">LIVE</span>. Tap any 3D viewport below to open Full Screen &amp; switch across all 8 futures.
            </p>
          </div>

          <div className="relative w-full h-[460px] rounded border border-primary bg-viewport-dark overflow-hidden shrink-0">
            <ViewportGrid
              tiles={tiles}
              onTileTap={(tileId) => {
                setSelectedTile(tileId);
                setFullscreenTileId(tileId);
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch pb-4">
            {filteredTiles.map((tile) => {
              const isLive = tile.action_id === "LIVE";
              const isVetoed = !isLive && tile.verdict === "vetoed";
              const isChosen = !isLive && tile.action_id === plan?.selected_action_id;
              const isSelected = selectedTileId === tile.action_id;
              const worstHotspot =
                tile.worst_case_result?.peak_hotspot_c ?? tile.final_state?.hotspot_c;
              const nominalHotspot = tile.nominal_result?.peak_hotspot_c;
              const ensKwh = tile.worst_case_result?.energy_not_served_kwh;
              const paramChips = formatParams(tile);

              return (
                <div
                  key={tile.action_id}
                  onClick={() => setSelectedTile(tile.action_id)}
                  className={`text-left bg-surface rounded p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors duration-state-change ${
                    isChosen || isSelected
                      ? "border-2 border-cobalt-blue"
                      : isVetoed
                      ? "border border-veto-red"
                      : isLive
                      ? "border border-primary"
                      : "border border-outline hover:border-primary"
                  }`}
                >
                  <div className="flex flex-col gap-2.5 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-mono-md font-semibold text-on-surface">
                          {tile.action_id}
                        </span>
                        {tile.source === "llm" && (
                          <span
                            title="Proposed by hybrid LLM advisor and verified by physics & guardrail"
                            className="font-mono text-mono-xs px-1.5 py-0.5 rounded bg-surface-canvas text-cobalt-blue border border-cobalt-blue font-semibold"
                          >
                            LLM
                          </span>
                        )}
                        {isChosen && (
                          <span className="font-mono text-mono-xs px-1.5 py-0.5 rounded bg-cobalt-blue text-on-cobalt-blue font-semibold">
                            SELECTED
                          </span>
                        )}
                      </div>
                      {isLive ? (
                        <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-approved-bg text-approved-text border border-approved-green font-semibold">
                          LIVE
                        </span>
                      ) : (
                        <span
                          className={`font-mono text-mono-xs px-2 py-0.5 rounded border ${
                            isVetoed
                              ? "bg-veto-bg text-veto-text border-veto-red"
                              : "bg-approved-bg text-approved-text border-approved-green"
                          }`}
                        >
                          {isVetoed ? "vetoed" : "approved"}
                        </span>
                      )}
                    </div>

                    <div
                      className="font-mono text-mono-xs text-on-surface truncate"
                      title={tile.label}
                    >
                      {tile.label}
                    </div>

                    <div className="border-t border-outline pt-2 flex flex-col gap-1 font-mono text-mono-xs tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-muted">
                          {isLive ? "Live Transformer Temp" : "Worst-Case Temp (Peak)"}
                        </span>
                        <span
                          className={`font-semibold ${
                            typeof worstHotspot === "number" && worstHotspot > 105
                              ? "text-veto-text"
                              : "text-on-surface"
                          }`}
                        >
                          {typeof worstHotspot === "number"
                            ? `${worstHotspot.toFixed(1)} °C`
                            : "—"}
                        </span>
                      </div>
                      {typeof nominalHotspot === "number" && (
                        <div className="flex justify-between">
                          <span className="text-muted">Nominal Temp</span>
                          <span className="text-on-surface">
                            {nominalHotspot.toFixed(1)} °C
                          </span>
                        </div>
                      )}
                      {typeof ensKwh === "number" && (
                        <div className="flex justify-between">
                          <span className="text-muted">Unserved Energy (ENS)</span>
                          <span className="text-on-surface">
                            {ensKwh.toFixed(1)} kWh
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {paramChips.map((chip) => (
                        <span
                          key={chip}
                          className="font-mono text-mono-xs px-2 py-0.5 rounded bg-surface-canvas border border-outline text-muted"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    {isVetoed && tile.veto_reason ? (
                      <div className="w-full font-mono text-mono-xs text-veto-text bg-veto-bg border border-veto-red rounded px-2.5 py-1.5 break-words">
                        {explainVeto(tile.veto_reason)}
                      </div>
                    ) : (
                      <div className="w-full font-mono text-mono-xs text-approved-text bg-approved-bg border border-approved-green rounded px-2.5 py-1.5">
                        {isLive
                          ? "Live operating trajectory"
                          : "Veto: NONE — All physics limits satisfied"}
                      </div>
                    )}

                    <button
                      type="button"
                      data-testid={`inspect-3d-${tile.action_id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTile(tile.action_id);
                        setFullscreenTileId(tile.action_id);
                      }}
                      className="w-full py-1.5 rounded border border-outline bg-surface-canvas hover:border-cobalt-blue hover:text-cobalt-blue font-mono text-mono-xs font-semibold uppercase transition-colors duration-state-change"
                    >
                      ⤢ Inspect 3D &amp; Full Screen
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <Fullscreen3DModal
            open={fullscreenTileId !== null}
            onClose={() => setFullscreenTileId(null)}
            title={`${formatScenarioName(plan?.scenario_id)} · Candidate Futures`}
            tiles={tiles}
            activeTileId={fullscreenTileId}
            onSelectTileId={(tid) => {
              setSelectedTile(tid);
              setFullscreenTileId(tid);
            }}
          />
        </>
      )}
    </div>
  );
}
