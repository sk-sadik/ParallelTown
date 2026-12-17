/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/scene/Viewport", () => ({
  Viewport: ({ tileId, onSelect }: { tileId: string; onSelect?: () => void }) => (
    <button
      type="button"
      data-testid={`mock-vp-${tileId}`}
      onClick={onSelect}
    >
      3D {tileId}
    </button>
  ),
}));

import { Futures } from "./Futures";
import { useAppStore } from "@/state/store";
import { useFlowStore } from "@/state/flowStore";
import type { CandidatePlan, MicrogridState, PlanResponse } from "@/models/contract";

function makeState(): MicrogridState {
  return {
    scenario_id: "heatwave",
    tile_id: "LIVE",
    timestamp_sim_min: 5,
    ambient_c: 44,
    top_oil_c: 86,
    hotspot_c: 103,
    load_pu: 0.9,
    bus_voltage_pu: 0.96,
    tank_m: 5.2,
    tank_min_m: 2.4,
    tank_max_m: 8.0,
    pump_pct: 1.0,
    intake_restricted: false,
    water_pump_kw: 35,
    ev_raw_kw: 460,
    ev_throttle_pct: 0,
    ev_hub_kw: 460,
    cold_storage_curtailed: false,
    cold_storage_kw: 120,
    hospital_kw: 150,
    clinic_telecom_kw: 80,
    homes_kw: 220,
    homes_curtail_pct: 0,
    school_kw: 60,
    school_curtail_pct: 0,
    bus_demand_kw: 960,
    solar_kw: 80,
    bess_kw: 0,
    bess_soc: 0.8,
    outage_active: false,
    gen_active: false,
    gen_kw: 0,
    gen_fuel_hours: 8,
    import_kw: 880,
    line_b_pu: 0.9,
    line_c_pu: 0.8,
    line_b_fault: false,
    aging_factor: 1.2,
    verdict: "approved",
    sim_hour: 16.8,
    storm_intensity: 0,
  };
}

function makeTile(id: CandidatePlan["action_id"], verdict: "approved" | "vetoed"): CandidatePlan {
  return {
    action_id: id,
    label: `${id} action`,
    source: "grid",
    parameters: {
      bess_kw: 200,
      ev_throttle_pct: 0.2,
      cold_storage_curtailed: false,
      pump_pct: 1,
      homes_curtail_pct: 0,
      school_curtail_pct: 0,
      reroute_to_line_c: false,
    },
    nominal_result: {
      peak_hotspot_c: 101,
      max_line_b_pu: 0.8,
      max_line_c_pu: 0.8,
      min_voltage_pu: 0.97,
      min_tank_m: 4.5,
      energy_not_served_kwh: 10,
    },
    worst_case_result: {
      peak_hotspot_c: verdict === "vetoed" ? 109 : 103,
      max_line_b_pu: 0.85,
      max_line_c_pu: 0.85,
      min_voltage_pu: 0.96,
      min_tank_m: 4.4,
      energy_not_served_kwh: 10,
    },
    verdict,
    veto_reason: verdict === "vetoed" ? "VETO_HOTSPOT: hotspot 109 > 105" : null,
    score: 0,
    timeline: [],
    final_state: makeState(),
  };
}

function makePlan(): PlanResponse {
  const tiles: CandidatePlan[] = [
    makeTile("plan_A", "vetoed"),
    makeTile("plan_B", "approved"),
    makeTile("plan_C", "approved"),
    makeTile("plan_D", "approved"),
    makeTile("plan_E", "vetoed"),
    makeTile("plan_F", "vetoed"),
    makeTile("plan_G", "vetoed"),
    makeTile("LIVE", "approved"),
  ];
  return {
    replay_id: "rep_fut01",
    scenario_id: "heatwave",
    total_candidates_evaluated: 100,
    compute_ms: 25,
    selected_action_id: "plan_B",
    selected_tile: tiles[1],
    requires_manager_approval: false,
    explanation: "Selected plan_B",
    tiles,
    trace: [],
  };
}

describe("Futures 8-scenario tap & Full Screen", () => {
  beforeEach(() => {
    const plan = makePlan();
    useAppStore.setState({ state: makeState(), plan, selectedTileId: "plan_B" });
    useFlowStore.setState({ plan });
  });

  it("opens full screen modal with all 8 scenarios when tapping a 3D model tile", () => {
    render(<Futures />);

    fireEvent.click(screen.getByTestId("mock-vp-plan_C"));
    expect(screen.getByTestId("fullscreen-3d-modal")).toBeInTheDocument();
    expect(screen.getByTestId("fullscreen-8-scenarios-bar")).toBeInTheDocument();

    // All 8 scenario tabs present inside the modal
    for (const id of ["plan_A", "plan_B", "plan_C", "plan_D", "plan_E", "plan_F", "plan_G", "LIVE"]) {
      expect(screen.getByTestId(`fs-tile-tab-${id}`)).toBeInTheDocument();
    }

    // Switching to plan_A updates the modal view
    fireEvent.click(screen.getByTestId("fs-tile-tab-plan_A"));
    expect(useAppStore.getState().selectedTileId).toBe("plan_A");

    // Exit closes the modal
    fireEvent.click(screen.getByTestId("close-fullscreen-3d"));
    expect(screen.queryByTestId("fullscreen-3d-modal")).not.toBeInTheDocument();
  });
});
