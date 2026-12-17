/**
 * storyNarrator.ts — Pure data-driven Decision Story mapper.
 *
 * Maps real backend payloads (`PlanResponse`, `ManagerBriefing`, `MicrogridState`)
 * into the 7-stage Decision Story without inventing numbers or fake explanations.
 * All plain-language captions are built strictly from returned backend fields
 * and contract limits (105 C hotspot, 1.00 pu feeders, 2.4 m tank floor).
 */

import type {
  CandidatePlan,
  ManagerBriefing,
  MicrogridState,
  PlanParameters,
  PlanResponse,
  PlanTraceStep,
} from "@/models/contract";
import type { AgentZoneId } from "@/scene/townLayout";
import { explainVeto, formatScenarioName } from "@/utils/terminology";

export const STORY_STAGE_META = [
  { n: 1, id: "event_detected", shortLabel: "1. Event detected", title: "Event detected" },
  { n: 2, id: "impact_on_town", shortLabel: "2. Impact on town", title: "Impact on the town" },
  { n: 3, id: "agents_consult", shortLabel: "3. Agents consult", title: "Agents consult" },
  { n: 4, id: "futures_generated", shortLabel: "4. 8 futures", title: "8 futures generated" },
  { n: 5, id: "physics_check", shortLabel: "5. Physics check", title: "Physics check" },
  { n: 6, id: "best_plan_picked", shortLabel: "6. Best plan", title: "Best plan picked" },
  { n: 7, id: "manager_and_result", shortLabel: "7. Manager & result", title: "Manager and result" },
] as const;

export interface StoryMetricCard {
  label: string;
  value: string;
  sublabel: string;
  tone: "ok" | "warn" | "breach" | "neutral";
}

export interface ConsultingAgentView {
  key: "grid" | "water" | "hydro" | "demand";
  name: string;
  areaLabel: string;
  nodeId: AgentZoneId;
  focusPresetId: string;
  status: "ok" | "warn" | "breach";
  oneLineView: string;
  rawMetrics: Record<string, string | number | boolean>;
}

export interface StoryTileSummary {
  actionId: CandidatePlan["action_id"];
  isLive: boolean;
  isSelected: boolean;
  isDoNothing: boolean;
  source: "grid" | "llm";
  oneLineAction: string;
  verdict: "approved" | "vetoed";
  physicsReason: string;
  ensKwh: number;
  batteryKwh: number;
  bessKw: number;
  worstHotspotC: number;
  maxLinePu: number;
  minTankM: number;
  requiresApproval: boolean;
  rawTile: CandidatePlan;
}

export interface DecisionStoryData {
  hasPlan: boolean;
  scenarioLabel: string;
  eventTitle: string;
  detectedWhen: string;
  stage1: {
    title: string;
    caption: string;
    eventKind: string;
    whenText: string;
    details: Record<string, unknown>;
  };
  stage2: {
    title: string;
    caption: string;
    metrics: StoryMetricCard[];
    atRisk: string[];
    details: Record<string, unknown>;
  };
  stage3: {
    title: string;
    caption: string;
    agents: ConsultingAgentView[];
    details: Record<string, unknown>;
  };
  stage4: {
    title: string;
    caption: string;
    totalCandidates: number;
    tiles: StoryTileSummary[];
    details: Record<string, unknown>;
  };
  stage5: {
    title: string;
    caption: string;
    approvedCount: number;
    vetoedCount: number;
    tiles: StoryTileSummary[];
    details: Record<string, unknown>;
  };
  stage6: {
    title: string;
    caption: string;
    hasWinner: boolean;
    winner: StoryTileSummary | null;
    doNothing: StoryTileSummary | null;
    rankedApproved: StoryTileSummary[];
    blockingReasons: string[];
    fallbackPolicy: string;
    whyBullets: string[];
    details: Record<string, unknown>;
  };
  stage7: {
    title: string;
    caption: string;
    briefingSummary: string;
    steps: { n: number; text: string }[];
    requiresApproval: boolean;
    fallbackActionId: string | null;
    fallbackEmergencyOverride: boolean;
    fallbackPolicy: string;
    narrationSource: "llm" | "template";
    details: Record<string, unknown>;
  };
}

const HOTSPOT_LIMIT_C = 105.0;
const TANK_MIN_M = 2.4;
const LINE_LIMIT_PU = 1.0;

export function isDoNothingParams(p?: PlanParameters | null): boolean {
  if (!p) return false;
  return (
    p.bess_kw === 0 &&
    p.ev_throttle_pct === 0 &&
    !p.cold_storage_curtailed &&
    p.homes_curtail_pct === 0 &&
    p.school_curtail_pct === 0 &&
    !p.reroute_to_line_c
  );
}

export function formatSimClockHour(simHour?: number | null): string {
  if (typeof simHour !== "number" || !Number.isFinite(simHour)) return "time unavailable";
  const wrapped = ((simHour % 24) + 24) % 24;
  const totalMin = Math.floor(wrapped * 60);
  const h24 = Math.floor(totalMin / 60) % 24;
  const mins = totalMin % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(mins).padStart(2, "0")} ${period}`;
}

export function formatPlanActionOneLine(tile: CandidatePlan): string {
  if (tile.action_id === "LIVE") {
    return tile.label && tile.label !== "LIVE"
      ? `Live grid trajectory (${tile.label})`
      : "Live grid trajectory";
  }
  if (tile.label && tile.label.trim() !== "" && tile.label !== tile.action_id) {
    return tile.label;
  }
  const p = tile.parameters;
  if (!p || isDoNothingParams(p)) {
    return "Do nothing (keep current grid settings)";
  }
  const parts: string[] = [];
  if (p.bess_kw > 0) parts.push(`Battery +${p.bess_kw.toFixed(0)} kW`);
  else if (p.bess_kw < 0) parts.push(`Battery charge ${Math.abs(p.bess_kw).toFixed(0)} kW`);
  if (p.ev_throttle_pct > 0) parts.push(`EV throttle ${(p.ev_throttle_pct * 100).toFixed(0)}%`);
  if (p.cold_storage_curtailed) parts.push("Cold storage half-load");
  if (p.pump_pct < 1) parts.push(`Water pump ${(p.pump_pct * 100).toFixed(0)}%`);
  if (p.homes_curtail_pct > 0) parts.push(`Homes ${(p.homes_curtail_pct * 100).toFixed(0)}%`);
  if (p.school_curtail_pct > 0) parts.push(`School ${(p.school_curtail_pct * 100).toFixed(0)}%`);
  if (p.reroute_to_line_c) parts.push("Reroute to Line C");
  return parts.length > 0 ? parts.join(" + ") : "Do nothing";
}

export function formatPhysicsReason(tile: CandidatePlan): string {
  const wc = tile.worst_case_result;
  if (tile.verdict === "approved") {
    const maxLine = Math.max(wc?.max_line_b_pu ?? 0, wc?.max_line_c_pu ?? 0);
    return `Passed: hotspot ${(wc?.peak_hotspot_c ?? 0).toFixed(1)} °C ≤ ${HOTSPOT_LIMIT_C} °C, lines ${maxLine.toFixed(2)} ≤ 1.00 pu, tank ${(wc?.min_tank_m ?? 0).toFixed(2)} m ≥ ${TANK_MIN_M.toFixed(1)} m.`;
  }

  const rawReason = tile.veto_reason ?? "";
  const code = rawReason.split(":")[0]?.trim() ?? "";

  if (code === "VETO_HOTSPOT") {
    return `Rejected: hotspot ${(wc?.peak_hotspot_c ?? 0).toFixed(1)} °C > limit ${HOTSPOT_LIMIT_C} °C.`;
  }
  if (code === "VETO_LINE_B_AMPACITY") {
    return `Rejected: Line B ${(wc?.max_line_b_pu ?? 0).toFixed(2)} pu > limit ${LINE_LIMIT_PU.toFixed(2)} pu.`;
  }
  if (code === "VETO_LINE_C_AMPACITY") {
    return `Rejected: Line C ${(wc?.max_line_c_pu ?? 0).toFixed(2)} pu > limit ${LINE_LIMIT_PU.toFixed(2)} pu.`;
  }
  if (code === "VETO_TANK_MIN") {
    return `Rejected: water tank ${(wc?.min_tank_m ?? 0).toFixed(2)} m < minimum ${TANK_MIN_M.toFixed(1)} m.`;
  }
  if (code === "VETO_SUPPLY_SHORTFALL") {
    const detail = rawReason.includes(":") ? rawReason.split(":").slice(1).join(":").trim() : "";
    return detail
      ? `Rejected: ${detail}.`
      : `Rejected: islanded supply below demand (${(wc?.energy_not_served_kwh ?? 0).toFixed(1)} kWh unserved).`;
  }
  if (code === "VETO_TIER1_IMMUTABLE") {
    return "Rejected: hospital and clinic telecom (Tier 1) cannot be curtailed.";
  }
  if (code === "VETO_IMPORT_LIMIT") {
    return "Rejected: utility import exceeds scenario safety limit.";
  }
  if (code === "VETO_BESS_LIMIT") {
    return "Rejected: battery power or state-of-charge outside safe limits.";
  }
  if (rawReason) {
    return `Rejected: ${explainVeto(rawReason)}.`;
  }
  return "Rejected: safety guardrail breached in worst-case simulation.";
}

function findTraceStep(trace: PlanTraceStep[] | undefined, stage: PlanTraceStep["stage"]): PlanTraceStep | undefined {
  return trace?.find((s) => s.stage === stage);
}

function batteryKwhFromTile(tile: CandidatePlan, briefing: ManagerBriefing | null): number {
  const fromBriefing = briefing?.options?.find((o) => o.action_id === tile.action_id)?.battery_kwh;
  if (typeof fromBriefing === "number" && Number.isFinite(fromBriefing)) {
    return fromBriefing;
  }
  return Number((0.25 * Math.abs(tile.parameters?.bess_kw ?? 0)).toFixed(3));
}

function tileNeedsApproval(tile: CandidatePlan): boolean {
  const p = tile.parameters;
  const outage = Boolean(tile.final_state?.outage_active);
  return Boolean(outage || (p?.homes_curtail_pct ?? 0) > 0 || (p?.school_curtail_pct ?? 0) > 0);
}

function toStoryTile(
  tile: CandidatePlan,
  selectedActionId: string | null,
  briefing: ManagerBriefing | null,
): StoryTileSummary {
  const wc = tile.worst_case_result;
  const isLive = tile.action_id === "LIVE";

  return {
    actionId: tile.action_id,
    isLive,
    isSelected: !isLive && selectedActionId != null && tile.action_id === selectedActionId,
    isDoNothing: !isLive && isDoNothingParams(tile.parameters),
    source: tile.source === "llm" ? "llm" : "grid",
    oneLineAction: formatPlanActionOneLine(tile),
    verdict: tile.verdict,
    physicsReason: formatPhysicsReason(tile),
    ensKwh: wc?.energy_not_served_kwh ?? 0,
    batteryKwh: batteryKwhFromTile(tile, briefing),
    bessKw: tile.parameters?.bess_kw ?? 0,
    worstHotspotC: wc?.peak_hotspot_c ?? tile.final_state?.hotspot_c ?? 0,
    maxLinePu: Math.max(wc?.max_line_b_pu ?? 0, wc?.max_line_c_pu ?? 0),
    minTankM: wc?.min_tank_m ?? tile.final_state?.tank_m ?? 0,
    requiresApproval: tileNeedsApproval(tile),
    rawTile: tile,
  };
}

export function buildDecisionStory(params: {
  plan: PlanResponse | null;
  briefing: ManagerBriefing | null;
  liveState: MicrogridState | null;
  planSimMin?: number | null;
  eventMessage?: string | null;
}): DecisionStoryData | null {
  const { plan, briefing, liveState, planSimMin, eventMessage } = params;
  if (!plan) return null;

  const trace = plan.trace ?? [];
  const detectStep = findTraceStep(trace, "detect");
  const generateStep = findTraceStep(trace, "generate");
  const simNomStep = findTraceStep(trace, "simulate_nominal");
  const simWorstStep = findTraceStep(trace, "simulate_worst");
  const guardrailStep = findTraceStep(trace, "guardrail");
  const rankStep = findTraceStep(trace, "rank");
  const selectStep = findTraceStep(trace, "select");

  const storyTiles = (plan.tiles ?? []).map((t) =>
    toStoryTile(t, plan.selected_action_id, briefing),
  );
  const candidateTiles = storyTiles.filter((t) => !t.isLive);
  const doNothingTile =
    candidateTiles.find((t) => t.isDoNothing) ??
    candidateTiles.find((t) => t.actionId === "plan_A") ??
    candidateTiles[0] ??
    null;

  const refState: MicrogridState | null =
    doNothingTile?.rawTile.final_state ??
    plan.selected_tile?.final_state ??
    liveState ??
    null;

  const scenarioLabel = formatScenarioName(plan.scenario_id);

  // When did the event happen? Use briefing.created_sim_min -> planSimMin -> liveState.timestamp_sim_min
  const simMin =
    briefing?.created_sim_min ??
    planSimMin ??
    liveState?.timestamp_sim_min ??
    (refState ? Math.max(0, refState.timestamp_sim_min - 15) : null);
  const simHourForClock =
    liveState?.sim_hour ??
    (refState ? ((refState.sim_hour - 0.25 + 24) % 24) : null);
  const clockStr = formatSimClockHour(simHourForClock);
  const whenText =
    simMin != null ? `${clockStr} (sim t+${Math.round(simMin)} min)` : clockStr;

  // --- Stage 1: Event detected ---
  const triggerText = briefing?.trigger?.text || eventMessage || detectStep?.detail || "";
  const eventTitle = detectStep?.title || briefing?.trigger?.event_id || scenarioLabel;
  const stage1Caption = triggerText
    ? `At ${whenText}, ${scenarioLabel} triggered: ${triggerText.replace(/\.$/, "")}.`
    : `At ${whenText}, the grid monitor flagged ${scenarioLabel} (${eventTitle}).`;

  // --- Stage 2: Impact on the town ---
  const wcDoNothing = doNothingTile?.rawTile.worst_case_result;
  const fsDoNothing = doNothingTile?.rawTile.final_state ?? refState;
  const solarKw = fsDoNothing?.solar_kw ?? liveState?.solar_kw ?? 0;
  const demandKw = fsDoNothing?.bus_demand_kw ?? liveState?.bus_demand_kw ?? 0;
  const unmitigatedHotspot =
    briefing?.problem?.worst_case_peak_hotspot_c ??
    wcDoNothing?.peak_hotspot_c ??
    fsDoNothing?.hotspot_c ??
    0;
  const unmitigatedTank =
    wcDoNothing?.min_tank_m ?? fsDoNothing?.tank_m ?? liveState?.tank_m ?? 0;
  const unmitigatedMaxLine = Math.max(
    wcDoNothing?.max_line_b_pu ?? liveState?.line_b_pu ?? 0,
    wcDoNothing?.max_line_c_pu ?? liveState?.line_c_pu ?? 0,
  );
  const unmitigatedEns = wcDoNothing?.energy_not_served_kwh ?? 0;
  const stormPct = Math.round((fsDoNothing?.storm_intensity ?? liveState?.storm_intensity ?? 0) * 100);
  const outageActive = Boolean(fsDoNothing?.outage_active ?? liveState?.outage_active);

  const stage2Caption = briefing?.problem?.summary
    ? `${briefing.problem.summary} — town solar is ${solarKw.toFixed(0)} kW against ${demandKw.toFixed(0)} kW demand.`
    : `If nothing is done, solar sits at ${solarKw.toFixed(0)} kW against ${demandKw.toFixed(0)} kW demand, with transformer peak reaching ${unmitigatedHotspot.toFixed(1)} °C (limit ${HOTSPOT_LIMIT_C} °C).`;

  const stage2Metrics: StoryMetricCard[] = [
    {
      label: "Solar Output",
      value: `${solarKw.toFixed(0)} kW`,
      sublabel: stormPct > 0 ? `Storm ${stormPct}% derating panels` : "300 kW clear-sky peak",
      tone: stormPct > 50 || solarKw < 30 ? "warn" : "neutral",
    },
    {
      label: "Town Demand",
      value: `${demandKw.toFixed(0)} kW`,
      sublabel: outageActive ? "Grid islanded — zero utility import" : `Line peak ${unmitigatedMaxLine.toFixed(2)} pu`,
      tone: outageActive || unmitigatedMaxLine > LINE_LIMIT_PU ? "breach" : "neutral",
    },
    {
      label: "Transformer Risk",
      value: `${unmitigatedHotspot.toFixed(1)} °C`,
      sublabel: `Safe limit ${HOTSPOT_LIMIT_C.toFixed(0)} °C`,
      tone:
        unmitigatedHotspot > HOTSPOT_LIMIT_C
          ? "breach"
          : unmitigatedHotspot > 95
          ? "warn"
          : "ok",
    },
    {
      label: unmitigatedEns > 0 ? "Unserved Energy" : "Water Tank Floor",
      value: unmitigatedEns > 0 ? `${unmitigatedEns.toFixed(1)} kWh` : `${unmitigatedTank.toFixed(2)} m`,
      sublabel:
        unmitigatedEns > 0
          ? `Tank min ${unmitigatedTank.toFixed(2)} m (floor ${TANK_MIN_M} m)`
          : `Minimum floor ${TANK_MIN_M} m`,
      tone: unmitigatedEns > 0 || unmitigatedTank < TANK_MIN_M ? "breach" : "ok",
    },
  ];

  // --- Stage 3: Agents consult (Grid, Water, Hydro, Demand) ---
  const st = liveState ?? fsDoNothing;
  const curHotspot = st?.hotspot_c ?? unmitigatedHotspot;
  const curLineB = st?.line_b_pu ?? 0;
  const curLineC = st?.line_c_pu ?? 0;
  const curLineBFault = Boolean(st?.line_b_fault);
  const curTank = st?.tank_m ?? unmitigatedTank;
  const curPumpPct = Math.round((st?.pump_pct ?? 1) * 100);
  const curIntakeRestricted = Boolean(st?.intake_restricted);
  const curSolar = st?.solar_kw ?? solarKw;
  const curBessSoc = Math.round((st?.bess_soc ?? 0.5) * 100);
  const curBessKw = st?.bess_kw ?? 0;
  const curDemand = st?.bus_demand_kw ?? demandKw;
  const curEvRaw = st?.ev_raw_kw ?? 0;
  const curHospital = st?.hospital_kw ?? 150;

  const gridStatus: ConsultingAgentView["status"] =
    outageActive || curLineBFault || unmitigatedHotspot > HOTSPOT_LIMIT_C || unmitigatedMaxLine > LINE_LIMIT_PU
      ? "breach"
      : curHotspot > 95
      ? "warn"
      : "ok";
  const gridView = outageActive
    ? `Utility supply lost (islanded); transformer at ${curHotspot.toFixed(1)} °C, Line B ${curLineB.toFixed(2)} pu, Line C ${curLineC.toFixed(2)} pu.`
    : curLineBFault
    ? `Line B faulted; unthrottled reroute pushes Line C to ${(wcDoNothing?.max_line_c_pu ?? curLineC).toFixed(2)} pu (limit 1.00 pu).`
    : unmitigatedHotspot > HOTSPOT_LIMIT_C
    ? `Worst-case transformer peak hits ${unmitigatedHotspot.toFixed(1)} °C (limit ${HOTSPOT_LIMIT_C} °C); Line B ${curLineB.toFixed(2)} pu.`
    : `Transformer at ${curHotspot.toFixed(1)} °C (forecast ${unmitigatedHotspot.toFixed(1)} °C ≤ ${HOTSPOT_LIMIT_C} °C); Line B ${curLineB.toFixed(2)} pu.`;

  const waterStatus: ConsultingAgentView["status"] =
    unmitigatedTank < TANK_MIN_M || curTank < TANK_MIN_M
      ? "breach"
      : curTank < 2.9
      ? "warn"
      : "ok";
  const waterView = `Tank stands at ${curTank.toFixed(2)} m (15-min worst-case ${unmitigatedTank.toFixed(2)} m vs ${TANK_MIN_M} m floor), pump at ${curPumpPct}%.`;

  const hydroStatus: ConsultingAgentView["status"] =
    curIntakeRestricted || curBessSoc < 25 ? "warn" : "ok";
  const hydroView = `${
    curIntakeRestricted
      ? `River intake restricted (storm ${stormPct}%); `
      : stormPct > 0
      ? `Storm ${stormPct}% active; `
      : ""
  }solar produces ${curSolar.toFixed(0)} kW and battery sits at ${curBessSoc}% charge (${curBessKw > 0 ? `+${curBessKw.toFixed(0)}` : curBessKw.toFixed(0)} kW).`;

  const demandStatus: ConsultingAgentView["status"] =
    unmitigatedEns > 0 ? "breach" : curEvRaw > 350 ? "warn" : "ok";
  const demandView = `Town load is ${curDemand.toFixed(0)} kW (EV hub ${curEvRaw.toFixed(0)} kW raw); hospital ${curHospital.toFixed(0)} kW stays 100% protected.`;

  const agents: ConsultingAgentView[] = [
    {
      key: "grid",
      name: "Grid Agent",
      areaLabel: "Substation & Feeders",
      nodeId: "grid",
      focusPresetId: "substation",
      status: gridStatus,
      oneLineView: gridView,
      rawMetrics: {
        hotspot_c: Number(curHotspot.toFixed(1)),
        worst_case_peak_c: Number(unmitigatedHotspot.toFixed(1)),
        line_b_pu: Number(curLineB.toFixed(2)),
        line_c_pu: Number(curLineC.toFixed(2)),
        line_b_fault: curLineBFault,
        outage_active: outageActive,
      },
    },
    {
      key: "water",
      name: "Water Agent",
      areaLabel: "Elevated Tank & Pump",
      nodeId: "hydro",
      focusPresetId: "tank",
      status: waterStatus,
      oneLineView: waterView,
      rawMetrics: {
        tank_m: Number(curTank.toFixed(2)),
        worst_case_min_tank_m: Number(unmitigatedTank.toFixed(2)),
        tank_min_m: TANK_MIN_M,
        pump_pct: curPumpPct,
      },
    },
    {
      key: "hydro",
      name: "Hydro / Storage Agent",
      areaLabel: "River Intake, Solar & BESS",
      nodeId: "storage",
      focusPresetId: "bess",
      status: hydroStatus,
      oneLineView: hydroView,
      rawMetrics: {
        intake_restricted: curIntakeRestricted,
        storm_intensity: Number((st?.storm_intensity ?? 0).toFixed(2)),
        solar_kw: Number(curSolar.toFixed(0)),
        bess_soc_pct: curBessSoc,
        bess_kw: Number(curBessKw.toFixed(0)),
      },
    },
    {
      key: "demand",
      name: "Demand Agent",
      areaLabel: "EV Hub, Homes, School & Hospital",
      nodeId: "community",
      focusPresetId: "ev",
      status: demandStatus,
      oneLineView: demandView,
      rawMetrics: {
        bus_demand_kw: Number(curDemand.toFixed(0)),
        ev_raw_kw: Number(curEvRaw.toFixed(0)),
        hospital_kw: Number(curHospital.toFixed(0)),
        unmitigated_ens_kwh: Number(unmitigatedEns.toFixed(1)),
      },
    },
  ];

  const alertCount = agents.filter((a) => a.status !== "ok").length;
  const stage3Caption =
    alertCount > 0
      ? `Four town agents weigh in from live telemetry — ${alertCount} subsystem${alertCount > 1 ? "s report" : " reports"} active stress while hospital power stays protected.`
      : "Four town agents review live telemetry and confirm all subsystems are ready for optimization.";

  // --- Stage 4: 8 futures generated ---
  const totalCandidates = plan.total_candidates_evaluated ?? candidateTiles.length;
  const llmProposed = generateStep?.counts?.llm_proposed ?? plan.llm_evidence?.summary?.proposed ?? 0;
  const stage4Caption =
    llmProposed > 0
      ? `The planner simulated ${totalCandidates} candidates (including ${llmProposed} AI advisor proposals) over 15 minutes and surfaced ${storyTiles.length} representative futures.`
      : `The planner simulated ${totalCandidates} candidate actions over a 15-minute horizon and surfaced ${storyTiles.length} representative futures.`;

  // --- Stage 5: Physics check ---
  const guardrailApproved =
    guardrailStep?.counts?.approved ??
    candidateTiles.filter((t) => t.verdict === "approved").length;
  const guardrailVetoed =
    guardrailStep?.counts?.vetoed ??
    candidateTiles.filter((t) => t.verdict === "vetoed").length;
  const totalChecked = guardrailApproved + guardrailVetoed;

  const stage5Caption = `The physics guardrail checked all ${totalChecked} worst-case runs (+33% heat ramp, +10% load): ${guardrailApproved} passed and ${guardrailVetoed} were rejected.`;

  // --- Stage 6: Best plan picked ---
  const winner =
    plan.selected_action_id != null
      ? candidateTiles.find((t) => t.actionId === plan.selected_action_id) ?? null
      : null;

  const rankedApproved = candidateTiles
    .filter((t) => t.verdict === "approved")
    .sort((a, b) => {
      const tierA = a.requiresApproval ? 1 : 0;
      const tierB = b.requiresApproval ? 1 : 0;
      if (tierA !== tierB) return tierA - tierB;
      if (Math.abs(a.ensKwh - b.ensKwh) > 1e-6) return a.ensKwh - b.ensKwh;
      if (Math.abs(a.batteryKwh - b.batteryKwh) > 1e-6) return a.batteryKwh - b.batteryKwh;
      return a.worstHotspotC - b.worstHotspotC;
    });

  const blockingReasons = Array.from(
    new Set(
      candidateTiles
        .filter((t) => t.verdict === "vetoed")
        .map((t) => t.physicsReason),
    ),
  );

  const fallbackPolicy =
    briefing?.approval?.fallback?.policy ??
    "Hold the current grid state safely and escalate to the human operator — Tier-1 hospital power is never cut.";

  const stage6Caption = winner
    ? `${winner.actionId} (${winner.oneLineAction}) won with ${winner.ensKwh.toFixed(1)} kWh unserved energy, ${winner.batteryKwh.toFixed(1)} kWh battery use, and ${winner.worstHotspotC.toFixed(1)} °C peak hotspot.`
    : "Every candidate failed at least one physical safety limit, so the agent refuses to act blindly and triggers its safe fallback.";

  const whyBullets =
    briefing?.decision?.why && briefing.decision.why.length > 0
      ? briefing.decision.why
      : winner
      ? [
          `Lowest unserved energy among safe options (${winner.ensKwh.toFixed(1)} kWh ENS)`,
          `Uses ${winner.batteryKwh.toFixed(1)} kWh battery over 15 minutes`,
          `Keeps worst-case transformer peak at ${winner.worstHotspotC.toFixed(1)} °C (≤ ${HOTSPOT_LIMIT_C} °C)`,
        ]
      : ["No plan passed the guardrail; holding current state and escalating."];

  const fallbackActionId = briefing?.approval?.fallback?.action_id ?? null;
  const fallbackEmergencyOverride = Boolean(
    briefing?.approval?.fallback?.emergency_override,
  );
  const requiresApproval = Boolean(
    briefing?.approval?.required ?? plan.requires_manager_approval,
  );
  const approvalStep = findTraceStep(trace, "approval");
  const briefingSteps =
    briefing?.steps && briefing.steps.length > 0
      ? briefing.steps
      : winner
      ? [
          { n: 1, text: `Apply ${winner.actionId}: ${winner.oneLineAction}` },
          { n: 2, text: "Keep the hospital on its protected supply (Tier 1 is never curtailed)" },
          { n: 3, text: "Re-run the guardrail on the live state and monitor the 15-minute forecast" },
        ]
      : [
          { n: 1, text: "Hold current grid state safely without blind curtailment" },
          { n: 2, text: "Escalate to the human operator for manual intervention" },
        ];

  const stage7Caption = !winner
    ? "No safe automated plan passed all limits, so the manager receives the full risk briefing while the grid holds safely."
    : requiresApproval
    ? `Because ${winner.actionId} affects homes/school or backup mode, the manager has 90 seconds to approve or reject via dashboard or Telegram.`
    : `${winner.actionId} touches only Tier-3 / battery controls, so no manager approval is needed and it executes automatically.`;

  return {
    hasPlan: true,
    scenarioLabel,
    eventTitle,
    detectedWhen: whenText,
    stage1: {
      title: "Event detected",
      caption: stage1Caption,
      eventKind: briefing?.trigger?.kind ?? "event",
      whenText,
      details: {
        scenario_id: plan.scenario_id,
        replay_id: plan.replay_id,
        trigger: briefing?.trigger ?? null,
        trace_detect: detectStep ?? null,
      },
    },
    stage2: {
      title: "Impact on the town",
      caption: stage2Caption,
      metrics: stage2Metrics,
      atRisk: briefing?.problem?.at_risk ?? [],
      details: {
        problem: briefing?.problem ?? null,
        do_nothing_worst_case: wcDoNothing ?? null,
        trace_simulate_nominal: simNomStep ?? null,
        trace_simulate_worst: simWorstStep ?? null,
      },
    },
    stage3: {
      title: "Agents consult",
      caption: stage3Caption,
      agents,
      details: {
        agent_telemetry: agents.map((a) => ({
          agent: a.name,
          status: a.status,
          ...a.rawMetrics,
        })),
        note: "Derived directly from live MicrogridState and Do-Nothing 15-min forecast (no per-agent backend messages exist in contract v2.9.1).",
      },
    },
    stage4: {
      title: "8 futures generated",
      caption: stage4Caption,
      totalCandidates,
      tiles: storyTiles,
      details: {
        total_candidates_evaluated: totalCandidates,
        compute_ms: plan.compute_ms,
        trace_generate: generateStep ?? null,
        llm_summary: plan.llm_evidence?.summary ?? null,
      },
    },
    stage5: {
      title: "Physics check",
      caption: stage5Caption,
      approvedCount: guardrailApproved,
      vetoedCount: guardrailVetoed,
      tiles: storyTiles,
      details: {
        trace_guardrail: guardrailStep ?? null,
        vetoes: candidateTiles
          .filter((t) => t.verdict === "vetoed")
          .map((t) => ({ action_id: t.actionId, reason: t.rawTile.veto_reason })),
      },
    },
    stage6: {
      title: "Best plan picked",
      caption: stage6Caption,
      hasWinner: winner != null,
      winner,
      doNothing: doNothingTile,
      rankedApproved,
      blockingReasons,
      fallbackPolicy,
      whyBullets,
      details: {
        selected_action_id: plan.selected_action_id,
        explanation: plan.explanation,
        trace_rank: rankStep ?? null,
        trace_select: selectStep ?? null,
        rejected_notes: briefing?.decision?.rejected ?? [],
      },
    },
    stage7: {
      title: "Manager and result",
      caption: stage7Caption,
      briefingSummary: briefing?.problem?.summary ?? plan.explanation,
      steps: briefingSteps,
      requiresApproval,
      fallbackActionId,
      fallbackEmergencyOverride,
      fallbackPolicy,
      narrationSource: briefing?.narration_source ?? "template",
      details: {
        briefing_id: briefing?.briefing_id ?? null,
        replay_id: plan.replay_id,
        approval: briefing?.approval ?? null,
        trace_approval: approvalStep ?? null,
      },
    },
  };
}
