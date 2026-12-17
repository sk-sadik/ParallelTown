import { describe, it, expect } from "vitest";
import { assessGridDanger } from "./dangerAlert";
import type { MicrogridState } from "@/models/contract";

function makeState(overrides: Partial<MicrogridState> = {}): MicrogridState {
  return {
    scenario_id: "baseline",
    tile_id: "LIVE",
    timestamp_sim_min: 0,
    ambient_c: 32,
    top_oil_c: 68,
    hotspot_c: 86,
    load_pu: 0.69,
    bus_voltage_pu: 0.985,
    tank_m: 5.6,
    tank_min_m: 2.4,
    tank_max_m: 8.0,
    pump_pct: 1.0,
    intake_restricted: false,
    water_pump_kw: 35,
    ev_raw_kw: 160,
    ev_throttle_pct: 0,
    ev_hub_kw: 160,
    cold_storage_curtailed: false,
    cold_storage_kw: 120,
    hospital_kw: 150,
    clinic_telecom_kw: 80,
    homes_kw: 220,
    homes_curtail_pct: 0,
    school_kw: 60,
    school_curtail_pct: 0,
    bus_demand_kw: 825,
    solar_kw: 220,
    bess_kw: -50,
    bess_soc: 0.82,
    outage_active: false,
    gen_active: false,
    gen_kw: 0,
    gen_fuel_hours: 8,
    import_kw: 655,
    line_b_pu: 0.67,
    line_c_pu: 0.67,
    line_b_fault: false,
    aging_factor: 0.26,
    verdict: "approved",
    sim_hour: 14.85,
    storm_intensity: 0,
    ...overrides,
  };
}

describe("assessGridDanger", () => {
  it("returns no danger on baseline nominal state", () => {
    const res = assessGridDanger(makeState());
    expect(res.isDanger).toBe(false);
    expect(res.severity).toBe("none");
  });

  it("flags critical danger on hotspot > 105 C, outage, line fault, or severe storm", () => {
    const hot = assessGridDanger(makeState({ hotspot_c: 108.4 }));
    expect(hot.isDanger).toBe(true);
    expect(hot.severity).toBe("critical");
    expect(hot.reasons[0]).toContain("108.4");

    const outage = assessGridDanger(makeState({ outage_active: true }));
    expect(outage.isDanger).toBe(true);
    expect(outage.severity).toBe("critical");

    const storm = assessGridDanger(makeState({ storm_intensity: 0.9 }));
    expect(storm.isDanger).toBe(true);
    expect(storm.severity).toBe("critical");
  });

  it("flags warning when approaching thermal or tank limit", () => {
    const warn = assessGridDanger(makeState({ hotspot_c: 99.5 }));
    expect(warn.isDanger).toBe(true);
    expect(warn.severity).toBe("warning");
  });
});
