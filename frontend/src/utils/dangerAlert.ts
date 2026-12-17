/**
 * dangerAlert.ts — Pure danger assessment derived strictly from live backend
 * MicrogridState, PlanResponse, and ActiveApprovalRecord fields.
 */

import type { MicrogridState, PlanResponse } from "@/models/contract";
import type { ActiveApprovalRecord } from "@/state/store";

export interface DangerAssessment {
  isDanger: boolean;
  severity: "none" | "warning" | "critical";
  headline: string;
  reasons: string[];
}

export function assessGridDanger(
  state: MicrogridState | null,
  plan?: PlanResponse | null,
  activeApproval?: ActiveApprovalRecord | null,
): DangerAssessment {
  if (!state) {
    return { isDanger: false, severity: "none", headline: "", reasons: [] };
  }

  const criticalReasons: string[] = [];
  const warningReasons: string[] = [];

  if (state.hotspot_c > 105.0) {
    criticalReasons.push(
      `Transformer hot-spot ${state.hotspot_c.toFixed(1)} °C > 105 °C limit`,
    );
  } else if (state.hotspot_c >= 98.0) {
    warningReasons.push(
      `Transformer hot-spot approaching limit (${state.hotspot_c.toFixed(1)} °C)`,
    );
  }

  if (state.outage_active) {
    criticalReasons.push("Utility grid outage active — islanded backup mode");
  }

  if (state.line_b_fault) {
    criticalReasons.push("Feeder Line B faulted");
  }
  if (state.line_b_pu > 1.0) {
    criticalReasons.push(
      `Line B overloaded at ${state.line_b_pu.toFixed(2)} pu (> 1.00 pu)`,
    );
  }
  if (state.line_c_pu > 1.0) {
    criticalReasons.push(
      `Line C overloaded at ${state.line_c_pu.toFixed(2)} pu (> 1.00 pu)`,
    );
  }

  if (state.tank_m < state.tank_min_m) {
    criticalReasons.push(
      `Water tank ${state.tank_m.toFixed(2)} m below ${state.tank_min_m.toFixed(1)} m minimum`,
    );
  } else if (state.tank_m < state.tank_min_m + 0.35) {
    warningReasons.push(
      `Water tank reserve low (${state.tank_m.toFixed(2)} m)`,
    );
  }

  if (state.storm_intensity >= 0.6) {
    criticalReasons.push(
      `Severe storm active (${Math.round(state.storm_intensity * 100)}% intensity)`,
    );
  }

  if (state.gen_active && state.gen_fuel_hours < 2.0) {
    criticalReasons.push(
      `Backup generator fuel critical (${state.gen_fuel_hours.toFixed(1)} h left)`,
    );
  }

  if (state.verdict === "vetoed") {
    criticalReasons.push("Live state breaches safety guardrail");
  }

  const hasBreachGuardrail = state.guardrails?.some((g) => g.status === "breach");
  if (hasBreachGuardrail && criticalReasons.length === 0) {
    criticalReasons.push("Guardrail limit breached");
  }

  if (
    activeApproval?.status === "pending" &&
    (criticalReasons.length > 0 || warningReasons.length > 0)
  ) {
    criticalReasons.push("Manager approval required for emergency mitigation");
  }

  // Also flag if Do-Nothing worst-case breaches while no action has been applied yet
  const doNothing = plan?.tiles?.find((t) => t.action_id === "plan_A");
  if (
    doNothing &&
    doNothing.verdict === "vetoed" &&
    activeApproval?.status !== "approved_executed" &&
    criticalReasons.length === 0
  ) {
    warningReasons.push(
      doNothing.veto_reason
        ? `15-min forecast risk: ${doNothing.veto_reason}`
        : "15-min forecast risk detected",
    );
  }

  const reasons = [...criticalReasons, ...warningReasons];
  if (criticalReasons.length > 0) {
    return {
      isDanger: true,
      severity: "critical",
      headline: `DANGER ALERT · ${criticalReasons[0]}`,
      reasons,
    };
  }
  if (warningReasons.length > 0) {
    return {
      isDanger: true,
      severity: "warning",
      headline: `WARNING · ${warningReasons[0]}`,
      reasons,
    };
  }

  return { isDanger: false, severity: "none", headline: "", reasons: [] };
}
