import { describe, it, expect } from "vitest";
import { buildDecisionStory, formatPhysicsReason } from "./storyNarrator";
import type {
  CandidatePlan,
  ManagerBriefing,
  MicrogridState,
  PlanResponse,
} from "@/models/contract";

function makeMicrogridState(overrides: Partial<MicrogridState> = {}): MicrogridState {
  return {
    scenario_id: "heatwave",
    tile_id: "LIVE",
    timestamp_sim_min: 12,
    ambient_c: 44,
    top_oil_c: 86,
    hotspot_c: 102.4,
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
    bess_soc: 0.82,
    outage_active: false,
    gen_active: false,
    gen_kw: 0,
    gen_fuel_hours: 8,
    import_kw: 880,
    line_b_pu: 0.91,
    line_c_pu: 0.84,
    line_b_fault: false,
    aging_factor: 1.4,
    verdict: "approved",
    sim_hour: 16.77,
    storm_intensity: 0,
    ...overrides,
  };
}

function makeTile(
  action_id: CandidatePlan["action_id"],
  label: string,
  verdict: "approved" | "vetoed",
  opts: {
    bess_kw?: number;
    ev_throttle_pct?: number;
    peak_hotspot_c?: number;
    ens_kwh?: number;
    min_tank_m?: number;
    max_line_b_pu?: number;
    max_line_c_pu?: number;
    veto_reason?: string | null;
  } = {},
): CandidatePlan {
  const peak = opts.peak_hotspot_c ?? (verdict === "approved" ? 103.5 : 108.9);
  const ens = opts.ens_kwh ?? 0;
  const minTank = opts.min_tank_m ?? 5.0;
  const maxB = opts.max_line_b_pu ?? 0.9;
  const maxC = opts.max_line_c_pu ?? 0.82;
  return {
    action_id,
    label,
    source: "grid",
    parameters: {
      bess_kw: opts.bess_kw ?? 0,
      ev_throttle_pct: opts.ev_throttle_pct ?? 0,
      cold_storage_curtailed: false,
      pump_pct: 1,
      homes_curtail_pct: 0,
      school_curtail_pct: 0,
      reroute_to_line_c: false,
    },
    nominal_result: {
      peak_hotspot_c: peak - 1.2,
      max_line_b_pu: maxB,
      max_line_c_pu: maxC,
      min_voltage_pu: 0.96,
      min_tank_m: minTank,
      energy_not_served_kwh: ens,
    },
    worst_case_result: {
      peak_hotspot_c: peak,
      max_line_b_pu: maxB,
      max_line_c_pu: maxC,
      min_voltage_pu: 0.95,
      min_tank_m: minTank,
      energy_not_served_kwh: ens,
    },
    verdict,
    veto_reason: opts.veto_reason ?? (verdict === "vetoed" ? `VETO_HOTSPOT: hotspot ${peak} > 105` : null),
    score: 0,
    timeline: [],
    final_state: makeMicrogridState({ hotspot_c: peak - 1.2 }),
  };
}

function makeSamplePlan(): PlanResponse {
  const tiles: CandidatePlan[] = [
    makeTile("plan_A", "Do nothing", "vetoed", { peak_hotspot_c: 108.9, ens_kwh: 0 }),
    makeTile("plan_B", "Battery 240 kW + EV 20%", "approved", { bess_kw: 240, ev_throttle_pct: 0.2, peak_hotspot_c: 104.2, ens_kwh: 23.0 }),
    makeTile("plan_C", "Battery 150 kW + EV 35%", "approved", { bess_kw: 150, ev_throttle_pct: 0.35, peak_hotspot_c: 103.1, ens_kwh: 40.3 }),
    makeTile("plan_D", "Battery 240 kW + EV 35%", "approved", { bess_kw: 240, ev_throttle_pct: 0.35, peak_hotspot_c: 102.0, ens_kwh: 40.3 }),
    makeTile("plan_E", "Small battery + light EV trim", "vetoed", { bess_kw: 80, ev_throttle_pct: 0.1, peak_hotspot_c: 106.8, ens_kwh: 11.5 }),
    makeTile("plan_F", "Battery 240 kW + EV 10%", "vetoed", { bess_kw: 240, ev_throttle_pct: 0.1, peak_hotspot_c: 105.3, ens_kwh: 11.5 }),
    makeTile("plan_G", "Pause water pump", "vetoed", { peak_hotspot_c: 101.0, min_tank_m: 2.1, veto_reason: "VETO_TANK_MIN: tank 2.10 < 2.40" }),
    makeTile("LIVE", "Battery 240 kW + EV 20%", "approved", { bess_kw: 240, ev_throttle_pct: 0.2, peak_hotspot_c: 104.2, ens_kwh: 23.0 }),
  ];

  return {
    replay_id: "rep_8f92a1",
    scenario_id: "heatwave",
    total_candidates_evaluated: 100,
    compute_ms: 42.3,
    selected_action_id: "plan_B",
    selected_tile: tiles[1],
    requires_manager_approval: false,
    explanation: "Selected plan_B",
    tiles,
    trace: [
      { n: 1, stage: "detect", title: "Forecast breach detected", detail: "Heatwave: hotspot reaches 108.9 C", elapsed_ms: 4, counts: {}, highlight_action_ids: ["plan_A"] },
      { n: 2, stage: "generate", title: "Generated 100 candidate plans", detail: "100 grid plans", elapsed_ms: 11, counts: { candidates: 100 }, highlight_action_ids: [] },
      { n: 3, stage: "simulate_nominal", title: "Simulated every plan", detail: "Forecast case", elapsed_ms: 20, counts: { simulations: 100 }, highlight_action_ids: [] },
      { n: 4, stage: "simulate_worst", title: "Re-ran worst case", detail: "Ambient x1.33", elapsed_ms: 30, counts: { simulations: 100 }, highlight_action_ids: [] },
      { n: 5, stage: "guardrail", title: "Guardrail checked", detail: "Vetoed 71. 29 passed.", elapsed_ms: 36, counts: { approved: 29, vetoed: 71 }, highlight_action_ids: [] },
      { n: 6, stage: "rank", title: "Ranked 29 plans", detail: "ENS -> BESS -> Hotspot", elapsed_ms: 39, counts: { ranked: 29 }, highlight_action_ids: ["plan_B"] },
      { n: 7, stage: "select", title: "Selected plan_B", detail: "Safe", elapsed_ms: 41, counts: {}, highlight_action_ids: ["plan_B"] },
      { n: 8, stage: "approval", title: "No approval needed", detail: "Tier 3 only", elapsed_ms: 42, counts: {}, highlight_action_ids: ["plan_B"] },
    ],
  };
}

describe("storyNarrator", () => {
  it("builds stages 1-6 strictly from real backend fields", () => {
    const plan = makeSamplePlan();
    const state = makeMicrogridState();
    const briefing: ManagerBriefing = {
      briefing_id: "a1b2c3d4",
      replay_id: "rep_8f92a1",
      created_sim_min: 12,
      trigger: { kind: "forecast_breach", event_id: "heatwave", text: "Heatwave pushes the transformer toward its limit" },
      problem: { summary: "If nothing is done: transformer hot-spot would reach 108.9 C (limit 105 C)", worst_case_peak_hotspot_c: 108.9, limit_c: 105, minutes_to_breach: 6, at_risk: ["transformer"] },
      options: [],
      decision: { selected_action_id: "plan_B", why: ["Least energy not served (23.0 kWh)"], rejected: [] },
      steps: [{ n: 1, text: "Discharge battery 240 kW" }],
      approval: { required: false, status: "not_required", channels: ["dashboard"], deadline_real_s: null, responded_by: null, fallback: { action_id: "plan_B", emergency_override: false, policy: "Run backup" } },
      narration_source: "template",
    };

    const story = buildDecisionStory({ plan, briefing, liveState: state, planSimMin: 12 });
    expect(story).not.toBeNull();
    expect(story!.stage1.caption).toContain("sim t+12 min");
    expect(story!.stage1.caption).toContain("Heatwave");
    expect(story!.stage2.metrics).toHaveLength(4);
    expect(story!.stage3.agents.map((a) => a.key)).toEqual(["grid", "water", "hydro", "demand"]);
    expect(story!.stage4.tiles).toHaveLength(8);
    expect(story!.stage5.approvedCount).toBe(29);
    expect(story!.stage5.vetoedCount).toBe(71);
    expect(story!.stage6.hasWinner).toBe(true);
    expect(story!.stage6.winner?.actionId).toBe("plan_B");
    expect(story!.stage6.rankedApproved[0].actionId).toBe("plan_B");
  });

  it("formats plain-English physics rejection reasons for hotspot and tank", () => {
    const hotTile = makeTile("plan_A", "Do nothing", "vetoed", { peak_hotspot_c: 112.0 });
    expect(formatPhysicsReason(hotTile)).toBe("Rejected: hotspot 112.0 °C > limit 105 °C.");

    const tankTile = makeTile("plan_G", "Pause pump", "vetoed", { min_tank_m: 2.1, veto_reason: "VETO_TANK_MIN: tank 2.10 < 2.40" });
    expect(formatPhysicsReason(tankTile)).toBe("Rejected: water tank 2.10 m < minimum 2.4 m.");
  });

  it("handles 'no approved plan' cleanly with blocking constraints and fallback policy", () => {
    const plan = makeSamplePlan();
    plan.selected_action_id = null;
    plan.tiles = plan.tiles.map((t) =>
      t.action_id === "LIVE" ? t : { ...t, verdict: "vetoed", veto_reason: "VETO_HOTSPOT: hotspot 108.9 > 105" },
    );

    const story = buildDecisionStory({ plan, briefing: null, liveState: makeMicrogridState() });
    expect(story).not.toBeNull();
    expect(story!.stage6.hasWinner).toBe(false);
    expect(story!.stage6.blockingReasons.length).toBeGreaterThan(0);
    expect(story!.stage6.fallbackPolicy).toContain("Hold");
  });
});
