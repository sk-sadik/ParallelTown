/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/LiveScene", () => ({
  LiveScene: () => <div data-testid="mock-live-scene">3D Town Mock</div>,
}));

import { DecisionStory } from "./DecisionStory";
import { useAppStore } from "@/state/store";
import { useFlowStore } from "@/state/flowStore";
import type { CandidatePlan, MicrogridState, PlanResponse } from "@/models/contract";

function makeState(): MicrogridState {
  return {
    scenario_id: "storm",
    tile_id: "LIVE",
    timestamp_sim_min: 0,
    ambient_c: 26,
    top_oil_c: 62,
    hotspot_c: 79,
    load_pu: 0.57,
    bus_voltage_pu: 0.97,
    tank_m: 2.65,
    tank_min_m: 2.4,
    tank_max_m: 8.0,
    pump_pct: 1.0,
    intake_restricted: true,
    water_pump_kw: 35,
    ev_raw_kw: 320,
    ev_throttle_pct: 0,
    ev_hub_kw: 320,
    cold_storage_curtailed: false,
    cold_storage_kw: 120,
    hospital_kw: 150,
    clinic_telecom_kw: 80,
    homes_kw: 220,
    homes_curtail_pct: 0,
    school_kw: 60,
    school_curtail_pct: 0,
    bus_demand_kw: 930,
    solar_kw: 10,
    bess_kw: 0,
    bess_soc: 0.68,
    outage_active: false,
    gen_active: false,
    gen_kw: 0,
    gen_fuel_hours: 8,
    import_kw: 920,
    line_b_pu: 0.85,
    line_c_pu: 0.75,
    line_b_fault: false,
    aging_factor: 0.1,
    verdict: "approved",
    sim_hour: 17.13,
    storm_intensity: 0.9,
  };
}

function makeTile(
  action_id: CandidatePlan["action_id"],
  label: string,
  verdict: "approved" | "vetoed",
  ens_kwh = 0,
  bess_kw = 0,
  peak = 82,
  veto_reason: string | null = null,
): CandidatePlan {
  return {
    action_id,
    label,
    source: "grid",
    parameters: {
      bess_kw,
      ev_throttle_pct: 0,
      cold_storage_curtailed: false,
      pump_pct: 1,
      homes_curtail_pct: 0,
      school_curtail_pct: 0,
      reroute_to_line_c: false,
    },
    nominal_result: {
      peak_hotspot_c: peak - 1,
      max_line_b_pu: 0.8,
      max_line_c_pu: 0.7,
      min_voltage_pu: 0.97,
      min_tank_m: verdict === "vetoed" ? 2.1 : 3.2,
      energy_not_served_kwh: ens_kwh,
    },
    worst_case_result: {
      peak_hotspot_c: peak,
      max_line_b_pu: 0.85,
      max_line_c_pu: 0.75,
      min_voltage_pu: 0.96,
      min_tank_m: verdict === "vetoed" ? 2.1 : 3.0,
      energy_not_served_kwh: ens_kwh,
    },
    verdict,
    veto_reason,
    score: 0,
    timeline: [],
    final_state: makeState(),
  };
}

function makePlan(): PlanResponse {
  const tiles = [
    makeTile("plan_A", "Do nothing", "vetoed", 0, 0, 84, "VETO_TANK_MIN: tank 2.10 < 2.40"),
    makeTile("plan_B", "Battery 260 kW + EV 35% + cold storage", "approved", 38, 260, 80),
    makeTile("plan_C", "EV 60% only", "approved", 60, 0, 81),
    makeTile("plan_D", "Battery 300 kW + EV 35%", "approved", 38, 300, 79),
    makeTile("plan_E", "Pause pump", "vetoed", 0, 0, 82, "VETO_TANK_MIN: tank 2.10 < 2.40"),
    makeTile("plan_F", "Full EV no BESS", "vetoed", 0, 0, 109, "VETO_HOTSPOT: hotspot 109.0 > 105"),
    makeTile("plan_G", "Overload Line B", "vetoed", 0, 0, 83, "VETO_LINE_B_AMPACITY: 1.15 > 1.00"),
    makeTile("LIVE", "Battery 260 kW + EV 35% + cold storage", "approved", 38, 260, 80),
  ];
  return {
    replay_id: "rep_storm01",
    scenario_id: "storm",
    total_candidates_evaluated: 100,
    compute_ms: 19,
    selected_action_id: "plan_B",
    selected_tile: tiles[1],
    requires_manager_approval: false,
    explanation: "Selected plan_B",
    tiles,
    trace: [
      { n: 1, stage: "detect", title: "Storm detected", detail: "Solar dropped to 10 kW", elapsed_ms: 2, counts: {}, highlight_action_ids: ["plan_A"] },
      { n: 2, stage: "generate", title: "Generated 100 candidates", detail: "Grid search", elapsed_ms: 5, counts: { candidates: 100 }, highlight_action_ids: [] },
      { n: 3, stage: "simulate_nominal", title: "Sim nominal", detail: "15m", elapsed_ms: 9, counts: { simulations: 100 }, highlight_action_ids: [] },
      { n: 4, stage: "simulate_worst", title: "Sim worst", detail: "15m", elapsed_ms: 14, counts: { simulations: 100 }, highlight_action_ids: [] },
      { n: 5, stage: "guardrail", title: "Guardrail", detail: "4 vetoed, 3 approved", elapsed_ms: 16, counts: { approved: 3, vetoed: 4 }, highlight_action_ids: [] },
      { n: 6, stage: "rank", title: "Rank", detail: "ENS then BESS then Hotspot", elapsed_ms: 18, counts: { ranked: 3 }, highlight_action_ids: ["plan_B"] },
      { n: 7, stage: "select", title: "Select plan_B", detail: "Best", elapsed_ms: 19, counts: {}, highlight_action_ids: ["plan_B"] },
      { n: 8, stage: "approval", title: "Auto-safe", detail: "Tier 3", elapsed_ms: 19, counts: {}, highlight_action_ids: ["plan_B"] },
    ],
  };
}

describe("DecisionStory (Phase 1)", () => {
  beforeEach(() => {
    useAppStore.setState({
      state: makeState(),
      plan: makePlan(),
      currentBriefing: null,
      selectedAgentFilter: null,
      storyAgentViews: null,
    });
    useFlowStore.setState({
      plan: makePlan(),
      briefing: null,
      storyStage: 1,
      storyAutoPlay: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts at stage 1 with Auto-play OFF and hides 8 tiles until stage 4", async () => {
    render(<DecisionStory />);

    expect(screen.getByTestId("story-panel-stage-1")).toBeInTheDocument();
    expect(screen.getByTestId("story-autoplay-toggle")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByTestId("stage4-tiles-grid")).not.toBeInTheDocument();

    // Advance to Stage 2 (Impact)
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-2")).toBeInTheDocument();
    expect(screen.queryByTestId("stage4-tiles-grid")).not.toBeInTheDocument();

    // Advance to Stage 3 (Agents consult) -> highlights active agent in store
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-3")).toBeInTheDocument();
    expect(useAppStore.getState().selectedAgentFilter).toBe("grid");

    fireEvent.click(screen.getByTestId("consult-agent-water"));
    expect(useAppStore.getState().selectedAgentFilter).toBe("hydro");

    // Advance to Stage 4 -> 8 plan tiles appear NOW
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-4")).toBeInTheDocument();
    expect(screen.getByTestId("stage4-tiles-grid")).toBeInTheDocument();

    // Advance to Stage 5 -> Physics check pass/fail reasons
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-5")).toBeInTheDocument();
    expect(
      screen.getAllByText(/Rejected: water tank 2\.10 m < minimum 2\.4 m/).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/Rejected: hotspot 109\.0 °C > limit 105 °C/),
    ).toBeInTheDocument();

    // Advance to Stage 6 -> Winner card + ranking order + ResultCards
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-6")).toBeInTheDocument();
    expect(screen.getByTestId("stage6-winner-card")).toHaveTextContent("plan_B");
    expect(screen.getByTestId("result-comparison-cards")).toBeInTheDocument();
    expect(screen.getByTestId("protected-critical-loads-line")).toHaveTextContent(
      /hospital on its own generator, Tier 1 never curtailed/i,
    );

    // Advance to Stage 7 -> Manager & result + Replay resets back to Stage 1
    fireEvent.click(screen.getByTestId("story-next-btn"));
    expect(screen.getByTestId("story-panel-stage-7")).toBeInTheDocument();
    expect(screen.getByTestId("stage7-manager-panel")).toBeInTheDocument();

    // Back button returns to Stage 6
    fireEvent.click(screen.getByTestId("story-back-btn"));
    expect(screen.getByTestId("story-panel-stage-6")).toBeInTheDocument();

    // Replay returns to Stage 1
    fireEvent.click(screen.getByTestId("story-replay-btn"));
    expect(await screen.findByTestId("story-panel-stage-1")).toBeInTheDocument();
  });

  it("advances every 5 seconds when Auto-play is toggled ON and pauses cleanly", () => {
    vi.useFakeTimers();
    render(<DecisionStory />);

    expect(screen.getByTestId("story-panel-stage-1")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("story-autoplay-toggle"));
    expect(screen.getByTestId("story-autoplay-toggle")).toHaveAttribute("aria-checked", "true");

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("story-panel-stage-2")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("story-pause-btn"));
    expect(screen.getByTestId("story-autoplay-toggle")).toHaveAttribute("aria-checked", "false");

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("story-panel-stage-2")).toBeInTheDocument();
  });
});
