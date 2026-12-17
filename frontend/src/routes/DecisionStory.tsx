/**
 * DecisionStory route — Guided, 7-stage walkthrough of how ParallelTown's
 * agents detect a crisis, consult across the town, rehearse 8 futures, verify
 * physics guardrails, pick the safest plan, get human approval, and show
 * before-vs-after results + deterministic replay.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import { LiveScene } from "@/components/LiveScene";
import { Fullscreen3DModal } from "@/components/Fullscreen3DModal";
import { DecisionStoryStepper } from "@/components/DecisionStoryStepper";
import { ResultCards } from "@/components/ResultCards";
import { useAppStore } from "@/state/store";
import { useFlowStore } from "@/state/flowStore";
import {
  buildDecisionStory,
  type ConsultingAgentView,
  type StoryTileSummary,
} from "@/utils/storyNarrator";
import type { AgentZoneId } from "@/scene/townLayout";

const AUTOPLAY_SECONDS = 5;
const MAX_STAGE = 7;

const QUICK_DEMOS: { id: string; label: string; prompt: string; scenario: string }[] = [
  { id: "storm", label: "Run Storm Demo", prompt: "create a storm", scenario: "storm" },
  { id: "heatwave", label: "Run Heatwave", prompt: "heatwave", scenario: "heatwave" },
  { id: "blackout", label: "Run Blackout", prompt: "blackout", scenario: "blackout" },
  { id: "line_b_fault", label: "Run Line B Fault", prompt: "line_b fault", scenario: "line_b_fault" },
];

function toneClasses(tone: "ok" | "warn" | "breach" | "neutral"): string {
  switch (tone) {
    case "ok":
      return "bg-approved-bg border-approved-green text-approved-text";
    case "warn":
      return "bg-warn-bg border-warn-amber text-warn-amber";
    case "breach":
      return "bg-veto-bg border-veto-red text-veto-text";
    default:
      return "bg-surface-canvas border-outline text-on-surface";
  }
}

export function DecisionStory() {
  const {
    liveState,
    appPlan,
    appBriefing,
    activeApproval,
    telegramEnabled,
    setState,
    setPlan: setAppPlan,
    setBriefing,
    setActiveApproval,
    handleApprovalUpdate,
    setActiveRoute,
    setSelectedAgentFilter,
    setStoryAgentViews,
  } = useAppStore((s) => ({
    liveState: s.state,
    appPlan: s.plan,
    appBriefing: s.currentBriefing,
    activeApproval: s.activeApproval,
    telegramEnabled: s.telegramEnabled,
    setState: s.setState,
    setPlan: s.setPlan,
    setBriefing: s.setBriefing,
    setActiveApproval: s.setActiveApproval,
    handleApprovalUpdate: s.handleApprovalUpdate,
    setActiveRoute: s.setActiveRoute,
    setSelectedAgentFilter: s.setSelectedAgentFilter,
    setStoryAgentViews: s.setStoryAgentViews,
  }));

  const {
    flowPlan,
    flowBriefing,
    planSimMin,
    eventResponse,
    storyStage,
    storyAutoPlay,
    hashVerified,
    setStoryStage,
    setStoryAutoPlay,
    setThinking,
    loadReplay,
    addToHistory,
  } = useFlowStore((s) => ({
    flowPlan: s.plan,
    flowBriefing: s.briefing,
    planSimMin: s.planSimMin,
    eventResponse: s.eventResponse,
    storyStage: s.storyStage,
    storyAutoPlay: s.storyAutoPlay,
    hashVerified: s.hashVerified,
    setStoryStage: s.setStoryStage,
    setStoryAutoPlay: s.setStoryAutoPlay,
    setThinking: s.setThinking,
    loadReplay: s.loadReplay,
    addToHistory: s.addToHistory,
  }));

  const plan = flowPlan ?? appPlan;
  const briefing = flowBriefing ?? appBriefing;

  const story = useMemo(
    () =>
      buildDecisionStory({
        plan,
        briefing,
        liveState,
        planSimMin,
        eventMessage: eventResponse?.message ?? null,
      }),
    [plan, briefing, liveState, planSimMin, eventResponse?.message],
  );

  const [activeAgentKey, setActiveAgentKey] =
    useState<ConsultingAgentView["key"]>("grid");
  const [autoPlaySecondsLeft, setAutoPlaySecondsLeft] = useState(AUTOPLAY_SECONDS);
  const autoPlayRemainingRef = useRef(AUTOPLAY_SECONDS);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [fullscreenTileId, setFullscreenTileId] = useState<string | null>(null);

  // Stage 7 Manager & Replay state
  const [replaying, setReplaying] = useState(false);
  const [replayNote, setReplayNote] = useState<string | null>(null);
  const [approvalSubmitting, setApprovalSubmitting] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [resendingTelegram, setResendingTelegram] = useState(false);
  const [dispatchingTelegram, setDispatchingTelegram] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const dispatchedBidRef = useRef<Set<string>>(new Set());

  const activeStage = Math.min(MAX_STAGE, Math.max(1, storyStage));

  // Auto-play timer: 5 seconds per stage when ON; stops cleanly at MAX_STAGE
  useEffect(() => {
    autoPlayRemainingRef.current = AUTOPLAY_SECONDS;
    setAutoPlaySecondsLeft(AUTOPLAY_SECONDS);

    if (!storyAutoPlay || !story) {
      return;
    }
    if (activeStage >= MAX_STAGE) {
      setStoryAutoPlay(false);
      return;
    }

    const interval = window.setInterval(() => {
      if (autoPlayRemainingRef.current <= 1) {
        autoPlayRemainingRef.current = AUTOPLAY_SECONDS;
        setAutoPlaySecondsLeft(AUTOPLAY_SECONDS);
        setStoryStage(Math.min(MAX_STAGE, activeStage + 1));
      } else {
        autoPlayRemainingRef.current -= 1;
        setAutoPlaySecondsLeft(autoPlayRemainingRef.current);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [storyAutoPlay, activeStage, story, setStoryStage, setStoryAutoPlay]);

  // Stage 3: sync active agent glow + hover label onto the 3D town without resetting camera
  useEffect(() => {
    if (!story || activeStage !== 3) {
      setSelectedAgentFilter(null);
      setStoryAgentViews(null);
      return;
    }

    const viewMap: Partial<Record<AgentZoneId, string>> = {};
    for (const ag of story.stage3.agents) {
      viewMap[ag.nodeId] = ag.oneLineView;
    }
    setStoryAgentViews(viewMap);

    const activeAgent =
      story.stage3.agents.find((a) => a.key === activeAgentKey) ??
      story.stage3.agents[0];
    if (activeAgent) {
      setSelectedAgentFilter(activeAgent.nodeId);
    }

    return () => {
      setSelectedAgentFilter(null);
      setStoryAgentViews(null);
    };
  }, [story, activeStage, activeAgentKey, setSelectedAgentFilter, setStoryAgentViews]);

  // Stage 7: dispatch deferred Telegram & arm 90s timer once user arrives at Stage 7
  const approvalStatus =
    activeApproval?.status ?? briefing?.approval.status ?? null;
  const isPendingApproval = approvalStatus === "pending";

  useEffect(() => {
    if (activeStage !== 7) return;
    const bid = activeApproval?.briefing_id;
    if (!bid || bid === "replay" || activeApproval?.status !== "pending") return;
    if (activeApproval?.expires_at != null) return;
    if (dispatchedBidRef.current.has(bid)) return;

    dispatchedBidRef.current.add(bid);
    setDispatchingTelegram(true);
    api
      .postDispatchApprovalTelegram(bid)
      .then((res) => {
        const latest = useAppStore.getState().activeApproval;
        if (latest && latest.briefing_id === bid && latest.status === "pending") {
          setActiveApproval({
            ...latest,
            expires_at: res.expires_at ?? Date.now() / 1000 + 90,
            telegram_warning: res.telegram_muted
              ? null
              : (res.telegram_warning ?? null),
          });
        }
      })
      .catch(() => {})
      .finally(() => setDispatchingTelegram(false));
  }, [
    activeStage,
    activeApproval?.briefing_id,
    activeApproval?.status,
    activeApproval?.expires_at,
    setActiveApproval,
  ]);

  // Stage 7: 2s polling while approval is pending so Telegram decisions/timeouts sync live
  useEffect(() => {
    const bid = activeApproval?.briefing_id;
    if (activeStage !== 7 || !bid || bid === "replay" || !isPendingApproval) {
      return;
    }
    const poll = window.setInterval(async () => {
      try {
        const st = await api.getApprovalState(bid);
        if (!st) return;
        if (st.plan) setAppPlan(st.plan);
        if (st.briefing) setBriefing(st.briefing);
        handleApprovalUpdate({
          type: "approval_update",
          briefing_id: st.briefing_id,
          plan_id: st.plan_id ?? null,
          action_id: st.action_id,
          backup_plan_id: st.backup_plan_id ?? st.fallback_action_id ?? null,
          status: st.status,
          source: st.source,
          responded_by: st.responded_by,
          message: st.message ?? null,
          expires_at: st.expires_at,
          rebrief_briefing_id: st.rebrief_briefing_id ?? null,
          telegram_warning: st.telegram_warning ?? null,
        });
      } catch {
        // non-fatal poll failure
      }
    }, 2000);
    return () => window.clearInterval(poll);
  }, [
    activeStage,
    activeApproval?.briefing_id,
    isPendingApproval,
    handleApprovalUpdate,
    setAppPlan,
    setBriefing,
  ]);

  // Stage 7: 500ms countdown tick while pending
  useEffect(() => {
    if (activeStage !== 7 || !isPendingApproval) return;
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [activeStage, isPendingApproval, activeApproval?.briefing_id]);

  const effectiveExpiresAtMs =
    activeApproval?.expires_at != null
      ? activeApproval.expires_at * 1000
      : briefing?.approval.expires_at != null
      ? briefing.approval.expires_at * 1000
      : null;
  const timerArmed = effectiveExpiresAtMs != null;
  const secondsLeft =
    isPendingApproval && effectiveExpiresAtMs != null
      ? Math.max(0, Math.ceil((effectiveExpiresAtMs - nowMs) / 1000))
      : isPendingApproval
      ? 90
      : 0;

  const handleRespondApproval = async (approved: boolean) => {
    const bid = activeApproval?.briefing_id ?? briefing?.briefing_id;
    if (!bid || bid === "replay" || approvalSubmitting || !isPendingApproval) return;

    setApprovalSubmitting(true);
    setDecisionError(null);
    const chosenId =
      activeApproval?.action_id ??
      briefing?.decision.selected_action_id ??
      plan?.selected_action_id ??
      "";
    if (approved && activeApproval) {
      setActiveApproval({
        ...activeApproval,
        status: "executing",
        message: `Executing ${chosenId}…`,
      });
    }

    try {
      const res = await api.postApprovalRespond(bid, {
        approved,
        responded_by: "dashboard",
      });
      if (res.state) setState(res.state);

      if (res.status === "approved_executed") {
        const planId = res.plan_id ?? activeApproval?.plan_id ?? plan?.replay_id ?? "";
        const execId = res.executed_action_id ?? chosenId;
        if (planId && plan) {
          addToHistory(planId, plan.scenario_id, execId);
        }
        setActiveApproval({
          briefing_id: bid,
          plan_id: planId,
          action_id: execId,
          backup_plan_id:
            activeApproval?.backup_plan_id ??
            story?.stage7.fallbackActionId ??
            null,
          status: "approved_executed",
          source: activeApproval?.source ?? "manual_event",
          responded_by: res.approval?.responded_by ?? "dashboard",
          expires_at: null,
          message: `Approved & executed ${execId} (${planId})`,
          telegram_warning: res.approval?.telegram_warning ?? null,
        });
      } else if (res.status === "rejected_rebrief" && res.rebrief_briefing && res.rebrief_approval) {
        setBriefing(res.rebrief_briefing);
        setActiveApproval({
          briefing_id: res.rebrief_approval.briefing_id,
          plan_id: res.rebrief_approval.plan_id ?? activeApproval?.plan_id ?? null,
          action_id: res.rebrief_approval.action_id,
          backup_plan_id:
            res.rebrief_approval.backup_plan_id ??
            res.rebrief_approval.fallback_action_id ??
            null,
          status: res.rebrief_approval.status as import("@/models/contract").ApprovalStatus,
          source: res.rebrief_approval.source,
          responded_by: res.rebrief_approval.responded_by,
          expires_at: res.rebrief_approval.expires_at,
          message: `Rejected ${chosenId} — re-brief sent to manager`,
          telegram_warning: res.rebrief_approval.telegram_warning ?? null,
        });
      } else if (res.approval) {
        setActiveApproval({
          briefing_id: res.approval.briefing_id,
          plan_id: res.approval.plan_id ?? null,
          action_id: res.approval.action_id,
          backup_plan_id:
            res.approval.backup_plan_id ??
            res.approval.fallback_action_id ??
            null,
          status: res.approval.status as import("@/models/contract").ApprovalStatus,
          source: res.approval.source,
          responded_by: res.approval.responded_by,
          expires_at: res.approval.expires_at,
          message: res.approval.message ?? null,
          rebrief_briefing_id: res.approval.rebrief_briefing_id ?? null,
          telegram_warning: res.approval.telegram_warning ?? null,
        });
      }
    } catch (err) {
      setDecisionError(
        err instanceof Error ? err.message : "Failed to submit approval decision",
      );
      if (activeApproval) {
        setActiveApproval({ ...activeApproval, status: "pending" });
      }
    } finally {
      setApprovalSubmitting(false);
    }
  };

  const handleResendTelegram = async () => {
    const bid = activeApproval?.briefing_id ?? briefing?.briefing_id;
    if (!bid || resendingTelegram) return;
    setResendingTelegram(true);
    try {
      const res = await api.postResendTelegram(bid);
      if (activeApproval) {
        setActiveApproval({
          ...activeApproval,
          telegram_warning:
            res.ok || res.muted ? null : (res.warning ?? "Telegram resend failed"),
        });
      }
    } catch (err) {
      if (activeApproval) {
        setActiveApproval({
          ...activeApproval,
          telegram_warning:
            err instanceof Error ? err.message : "Telegram resend error",
        });
      }
    } finally {
      setResendingTelegram(false);
    }
  };

  const handleReplay = async () => {
    if (!plan || replaying) return;
    setStoryAutoPlay(false);
    setReplaying(true);
    setReplayNote(null);
    try {
      if (plan.replay_id) {
        const res = await api.getReplay(plan.replay_id);
        const resolvedHash = res.recomputed_hash ?? res.hash ?? null;
        if (res.plan_response) {
          setAppPlan(res.plan_response);
          loadReplay(
            res.replay_id,
            res.plan_response,
            res.match,
            resolvedHash,
            res.stored_hash,
          );
          setReplayNote(
            res.match
              ? `Replayed from stored trace ${res.replay_id} (SHA-256 verified)`
              : `Replayed from stored trace ${res.replay_id}`,
          );
        } else {
          setStoryStage(1);
          setReplayNote("Replayed stored decision story from Stage 1.");
        }
      } else {
        setStoryStage(1);
        setReplayNote("Replayed stored decision story from Stage 1.");
      }
    } catch {
      // Offline / local test fallback: replay stored trace in memory
      setStoryStage(1);
      setReplayNote("Replayed stored decision story from Stage 1.");
    } finally {
      setReplaying(false);
    }
  };

  const handleQuickDemo = async (demo: (typeof QUICK_DEMOS)[number]) => {
    if (demoLoading) return;
    setDemoLoading(demo.id);
    setDemoError(null);
    setReplayNote(null);
    try {
      const resetState = await api.postReset({
        scenario_id: demo.scenario,
        start_hour: demo.scenario === "storm" ? 17.13 : 16.5,
        seed: 42,
      });
      setState(resetState);

      const evRes = await api.postEvent({
        text: demo.prompt,
        confirmed: true,
        defer_telegram: true,
      });

      if (evRes.briefing) {
        setBriefing(evRes.briefing);
      }
      if (evRes.plan) {
        setAppPlan(evRes.plan);
        useFlowStore.setState({ briefing: evRes.briefing ?? null });
        setThinking(evRes.plan, resetState.timestamp_sim_min ?? 0);
        setStoryAutoPlay(false);
        setStoryStage(1);
      }
      if (evRes.briefing_id) {
        setActiveApproval({
          briefing_id: evRes.briefing_id,
          plan_id: evRes.plan_id ?? evRes.briefing?.replay_id ?? null,
          action_id:
            evRes.briefing?.decision.selected_action_id ??
            evRes.plan?.selected_action_id ??
            null,
          backup_plan_id:
            evRes.backup_plan_id ??
            evRes.briefing?.approval.fallback.action_id ??
            null,
          status: evRes.requires_manager_approval ? "pending" : "not_required",
          source: "manual_event",
          responded_by: null,
          expires_at: evRes.expires_at ?? null,
          message: evRes.briefing?.problem.summary ?? evRes.message,
          telegram_warning: evRes.telegram_muted
            ? null
            : (evRes.telegram_warning ?? null),
        });
      }
    } catch (err) {
      setDemoError(
        err instanceof Error ? err.message : "Failed to start scenario demo",
      );
    } finally {
      setDemoLoading(null);
    }
  };

  // Empty state before any scenario/event has been planned
  if (!story) {
    return (
      <div className="p-6 h-full overflow-y-auto bg-surface-canvas flex flex-col items-center justify-center">
        <div className="max-w-2xl w-full bg-surface border border-outline rounded p-8 flex flex-col gap-5">
          <div>
            <span className="font-mono text-mono-xs px-2.5 py-1 rounded bg-surface-canvas border border-outline text-cobalt-blue uppercase font-semibold">
              Decision Story
            </span>
            <h1 className="font-headline text-2xl font-semibold text-on-surface mt-3">
              No scenario story loaded yet
            </h1>
            <p className="font-body text-[16px] leading-relaxed text-on-surface-muted mt-2">
              Trigger an event from Playground or run one of the preset emergencies below to walk through all 7 stages step by step.
            </p>
          </div>

          {demoError && (
            <div className="p-3 rounded bg-veto-bg border border-veto-red text-[16px] text-veto-text">
              {demoError}
            </div>
          )}

          {demoLoading ? (
            <div
              data-testid="story-loading-skeleton"
              className="border border-outline rounded p-5 bg-surface-canvas flex flex-col gap-3"
            >
              <div className="font-mono text-mono-sm font-semibold text-cobalt-blue uppercase">
                Simulating 8 futures and running physics guardrail…
              </div>
              <div className="h-3.5 w-3/4 bg-surface-muted rounded animate-pulse" />
              <div className="h-3.5 w-1/2 bg-surface-muted rounded animate-pulse" />
              <div className="grid grid-cols-4 gap-2 pt-2">
                {[0, 1, 2, 3].map((k) => (
                  <div key={k} className="h-14 bg-surface-muted rounded animate-pulse" />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              {QUICK_DEMOS.map((d, idx) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => void handleQuickDemo(d)}
                  className={`px-4 py-2.5 rounded font-mono text-mono-sm font-semibold uppercase transition-colors duration-state-change ${
                    idx === 0
                      ? "bg-primary text-on-primary hover:opacity-90"
                      : "bg-surface-canvas text-on-surface border border-outline hover:border-primary"
                  }`}
                >
                  {d.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setActiveRoute("playground")}
                className="px-4 py-2.5 rounded border border-cobalt-blue text-cobalt-blue bg-surface hover:bg-surface-canvas font-mono text-mono-sm uppercase"
              >
                Open Playground
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const show3DTown = activeStage <= 3;
  const executedTile =
    activeApproval?.action_id && plan?.tiles
      ? story.stage4.tiles.find((t) => t.actionId === activeApproval.action_id) ??
        story.stage6.winner
      : story.stage6.winner;

  return (
    <div className="p-5 h-full overflow-y-auto bg-surface-canvas flex flex-col gap-4">
      {/* Persistent 7-stage horizontal stepper + controls */}
      <DecisionStoryStepper
        activeStage={activeStage}
        maxAvailableStage={MAX_STAGE}
        autoPlay={storyAutoPlay}
        autoPlaySecondsLeft={autoPlaySecondsLeft}
        replaying={replaying}
        onSelectStage={(s) => {
          setStoryAutoPlay(false);
          setStoryStage(s);
        }}
        onBack={() => {
          setStoryAutoPlay(false);
          setStoryStage(activeStage - 1);
        }}
        onNext={() => {
          setStoryAutoPlay(false);
          setStoryStage(Math.min(MAX_STAGE, activeStage + 1));
        }}
        onToggleAutoPlay={() => setStoryAutoPlay(!storyAutoPlay)}
        onPauseAutoPlay={() => setStoryAutoPlay(false)}
        onReplay={() => void handleReplay()}
      />

      {replayNote && (
        <div
          data-testid="story-replay-banner"
          className="px-4 py-2 rounded border border-approved-green bg-approved-bg text-approved-text font-mono text-mono-xs flex items-center justify-between gap-3 shrink-0"
        >
          <span>✓ {replayNote}</span>
          <button
            type="button"
            onClick={() => setReplayNote(null)}
            className="underline uppercase"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Area: 3D Town stays mounted so camera never resets across Back/Next */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div
          className={
            show3DTown
              ? "lg:col-span-6 bg-viewport-dark border border-primary rounded overflow-hidden flex flex-col min-h-[360px]"
              : "hidden"
          }
        >
          <div className="px-4 py-2.5 border-b border-outline-strong/30 flex items-center justify-between font-mono text-mono-xs text-on-viewport-dark bg-viewport-dark shrink-0">
            <span className="font-semibold uppercase tracking-wider">
              3D Town Digital Twin · {story.scenarioLabel}
            </span>
            <span className="text-muted">
              {activeStage === 3
                ? "Active agent highlighted on town"
                : "Tap 3D town for Full Screen"}
            </span>
          </div>
          <div className="relative flex-1 min-h-[320px]">
            <LiveScene />
          </div>
        </div>

        {/* Active Stage Card */}
        <section
          data-testid={`story-panel-stage-${activeStage}`}
          className={`${
            show3DTown ? "lg:col-span-6" : "lg:col-span-12"
          } bg-surface border border-outline rounded p-6 flex flex-col justify-between gap-5 overflow-y-auto`}
        >
          {replaying ? (
            <div className="flex flex-col gap-3 py-6">
              <div className="font-mono text-mono-sm text-cobalt-blue uppercase font-semibold">
                Replaying stored trace &amp; verifying SHA-256 checksum…
              </div>
              <div className="h-4 w-2/3 bg-surface-muted rounded animate-pulse" />
              <div className="h-24 w-full bg-surface-muted rounded animate-pulse" />
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* Stage Header + ONE Plain-Language Sentence (min 16px body text) */}
              <header className="border-b border-outline pb-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-mono-xs px-2.5 py-1 rounded bg-surface-canvas border border-outline text-cobalt-blue font-semibold uppercase">
                      Stage {activeStage} · {story.scenarioLabel}
                    </span>
                    {hashVerified && (
                      <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-approved-bg border border-approved-green text-approved-text font-semibold uppercase">
                        Hash Verified Replay
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-mono-xs text-muted tabular-nums">
                    Plan {plan?.replay_id ?? "—"} · {plan ? `${plan.compute_ms.toFixed(0)} ms` : ""}
                  </span>
                </div>
                <h1 className="font-headline text-2xl font-semibold text-on-surface">
                  {activeStage === 1 && story.stage1.title}
                  {activeStage === 2 && story.stage2.title}
                  {activeStage === 3 && story.stage3.title}
                  {activeStage === 4 && story.stage4.title}
                  {activeStage === 5 && story.stage5.title}
                  {activeStage === 6 && story.stage6.title}
                  {activeStage === 7 && story.stage7.title}
                </h1>
                <p
                  data-testid="story-stage-caption"
                  className="font-body text-[17px] leading-relaxed text-on-surface"
                >
                  {activeStage === 1 && story.stage1.caption}
                  {activeStage === 2 && story.stage2.caption}
                  {activeStage === 3 && story.stage3.caption}
                  {activeStage === 4 && story.stage4.caption}
                  {activeStage === 5 && story.stage5.caption}
                  {activeStage === 6 && story.stage6.caption}
                  {activeStage === 7 && story.stage7.caption}
                </p>
              </header>

              {/* STAGE 1: Event detected */}
              {activeStage === 1 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-1">
                    <span className="font-mono text-mono-xs text-muted uppercase">
                      What Happened
                    </span>
                    <span className="font-body text-[16px] font-semibold text-on-surface">
                      {story.eventTitle}
                    </span>
                    <span className="font-body text-[16px] text-on-surface-muted">
                      {story.scenarioLabel}
                    </span>
                  </div>
                  <div className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-1">
                    <span className="font-mono text-mono-xs text-muted uppercase">
                      When Detected
                    </span>
                    <span className="font-body text-[16px] font-semibold text-on-surface tabular-nums">
                      {story.stage1.whenText}
                    </span>
                    <span className="font-mono text-mono-xs text-muted uppercase">
                      Trigger: {story.stage1.eventKind.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
              )}

              {/* STAGE 2: Impact on the town */}
              {activeStage === 2 && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {story.stage2.metrics.map((m) => (
                      <div
                        key={m.label}
                        className={`p-4 rounded border flex flex-col gap-1 ${toneClasses(m.tone)}`}
                      >
                        <span className="font-mono text-mono-xs uppercase font-semibold opacity-85">
                          {m.label}
                        </span>
                        <span className="font-mono text-2xl font-semibold tabular-nums">
                          {m.value}
                        </span>
                        <span className="font-body text-[16px] opacity-90">
                          {m.sublabel}
                        </span>
                      </div>
                    ))}
                  </div>
                  {story.stage2.atRisk.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-mono-xs text-muted uppercase">
                        Subsystems at risk:
                      </span>
                      {story.stage2.atRisk.map((item) => (
                        <span
                          key={item}
                          className="font-mono text-mono-xs px-2.5 py-1 rounded bg-veto-bg text-veto-text border border-veto-red uppercase font-semibold"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STAGE 3: Agents consult */}
              {activeStage === 3 && (
                <div className="flex flex-col gap-3">
                  <div className="font-body text-[16px] text-on-surface-muted">
                    Click any agent below to highlight and hover its live status above its area in the 3D town:
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    {story.stage3.agents.map((ag) => {
                      const isActive = activeAgentKey === ag.key;
                      return (
                        <button
                          key={ag.key}
                          type="button"
                          data-testid={`consult-agent-${ag.key}`}
                          onClick={() => setActiveAgentKey(ag.key)}
                          className={`text-left p-4 rounded border transition-colors duration-state-change flex flex-col gap-1.5 ${
                            isActive
                              ? "border-2 border-cobalt-blue bg-surface-canvas"
                              : "border-outline bg-surface hover:border-primary"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-mono-sm font-semibold text-on-surface uppercase">
                                {ag.name}
                              </span>
                              <span className="font-mono text-mono-xs text-muted">
                                · {ag.areaLabel}
                              </span>
                            </div>
                            <span
                              className={`font-mono text-mono-xs px-2 py-0.5 rounded border uppercase font-semibold ${toneClasses(ag.status)}`}
                            >
                              {ag.status === "ok"
                                ? "Nominal"
                                : ag.status === "warn"
                                ? "Watch"
                                : "Alert"}
                            </span>
                          </div>
                          <p className="font-body text-[16px] text-on-surface leading-snug">
                            {ag.oneLineView}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STAGE 4: 8 futures generated (tiles appear NOW) */}
              {activeStage === 4 && (
                <div
                  data-testid="stage4-tiles-grid"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
                >
                  {story.stage4.tiles.map((t) => (
                    <TileCardStage4
                      key={t.actionId}
                      tile={t}
                      onInspect={() => setFullscreenTileId(t.actionId)}
                    />
                  ))}
                </div>
              )}

              {/* STAGE 5: Physics check */}
              {activeStage === 5 && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-3 font-mono text-mono-sm">
                    <span className="px-3 py-1 rounded bg-approved-bg text-approved-text border border-approved-green font-semibold">
                      ✓ {story.stage5.approvedCount} Passed
                    </span>
                    <span className="px-3 py-1 rounded bg-veto-bg text-veto-text border border-veto-red font-semibold">
                      ✕ {story.stage5.vetoedCount} Rejected
                    </span>
                  </div>
                  <div
                    data-testid="stage5-tiles-grid"
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
                  >
                    {story.stage5.tiles.map((t) => (
                      <TileCardStage5
                        key={t.actionId}
                        tile={t}
                        onInspect={() => setFullscreenTileId(t.actionId)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* STAGE 6: Best plan picked + Result Cards */}
              {activeStage === 6 && (
                <div className="flex flex-col gap-5">
                  {story.stage6.hasWinner && story.stage6.winner ? (
                    <>
                      <div
                        data-testid="stage6-winner-card"
                        className="p-5 rounded border-2 border-approved-green bg-approved-bg flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-mono-xs px-2.5 py-1 rounded bg-approved-green text-on-primary font-semibold uppercase">
                              Chosen Winner
                            </span>
                            <span className="font-mono text-xl font-semibold text-approved-text">
                              {story.stage6.winner.actionId}
                            </span>
                          </div>
                          <span className="font-mono text-mono-xs px-2.5 py-1 rounded bg-surface border border-approved-green text-approved-text uppercase">
                            {story.stage6.winner.requiresApproval
                              ? "Requires Manager Approval"
                              : "Tier 3 / Auto-Safe"}
                          </span>
                        </div>
                        <div className="font-body text-[18px] font-semibold text-on-surface">
                          {story.stage6.winner.oneLineAction}
                        </div>
                        <ul className="list-disc list-inside space-y-1 font-body text-[16px] text-on-surface">
                          {story.stage6.whyBullets.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Ranking Rule Order */}
                      <div className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-2">
                        <span className="font-mono text-mono-xs font-semibold text-muted uppercase">
                          How plans are ranked (in strict priority order)
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-body text-[16px]">
                          <div className="p-3 rounded bg-surface border border-outline">
                            <span className="font-mono text-mono-xs text-cobalt-blue font-semibold">
                              1. LEAST ENERGY NOT SERVED
                            </span>
                            <div className="font-mono text-lg font-semibold text-on-surface mt-1 tabular-nums">
                              {story.stage6.winner.ensKwh.toFixed(1)} kWh
                            </div>
                          </div>
                          <div className="p-3 rounded bg-surface border border-outline">
                            <span className="font-mono text-mono-xs text-cobalt-blue font-semibold">
                              2. LEAST BATTERY USE
                            </span>
                            <div className="font-mono text-lg font-semibold text-on-surface mt-1 tabular-nums">
                              {story.stage6.winner.batteryKwh.toFixed(1)} kWh
                            </div>
                          </div>
                          <div className="p-3 rounded bg-surface border border-outline">
                            <span className="font-mono text-mono-xs text-cobalt-blue font-semibold">
                              3. LOWEST WORST HOTSPOT
                            </span>
                            <div className="font-mono text-lg font-semibold text-on-surface mt-1 tabular-nums">
                              {story.stage6.winner.worstHotspotC.toFixed(1)} °C
                            </div>
                          </div>
                        </div>
                      </div>

                      {story.stage6.rankedApproved.length > 0 && (
                        <div className="border border-outline rounded overflow-hidden">
                          <div className="px-4 py-2.5 bg-surface-canvas border-b border-outline font-mono text-mono-xs font-semibold text-muted uppercase">
                            Approved plans ranked ({story.stage6.rankedApproved.length})
                          </div>
                          <div className="divide-y divide-outline">
                            {story.stage6.rankedApproved.map((t, idx) => (
                              <div
                                key={t.actionId}
                                className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                                  t.isSelected ? "bg-approved-bg/60" : "bg-surface"
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="font-mono text-mono-sm font-semibold text-cobalt-blue">
                                    #{idx + 1} {t.actionId}
                                  </span>
                                  <span className="font-body text-[16px] text-on-surface">
                                    {t.oneLineAction}
                                  </span>
                                </div>
                                <div className="flex items-center gap-4 font-mono text-mono-xs tabular-nums text-on-surface-muted">
                                  <span>ENS {t.ensKwh.toFixed(1)} kWh</span>
                                  <span>Batt {t.batteryKwh.toFixed(1)} kWh</span>
                                  <span>Peak {t.worstHotspotC.toFixed(1)} °C</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <ResultCards
                        doNothing={story.stage6.doNothing}
                        chosen={story.stage6.winner}
                      />
                    </>
                  ) : (
                    <div
                      data-testid="stage6-no-approved-card"
                      className="p-5 rounded border-2 border-veto-red bg-veto-bg flex flex-col gap-3"
                    >
                      <div className="font-mono text-mono-sm font-semibold text-veto-text uppercase">
                        No Approved Plan Passed All Safety Limits
                      </div>
                      <div className="font-body text-[16px] text-on-surface">
                        <strong>Emergency fallback:</strong> {story.stage6.fallbackPolicy}
                      </div>
                      {story.stage6.blockingReasons.length > 0 && (
                        <div className="flex flex-col gap-1 pt-1">
                          <span className="font-mono text-mono-xs text-veto-text uppercase font-semibold">
                            Constraints that blocked candidates:
                          </span>
                          <ul className="list-disc list-inside font-body text-[16px] text-veto-text space-y-1">
                            {story.stage6.blockingReasons.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STAGE 7: Manager and result */}
              {activeStage === 7 && (
                <div
                  data-testid="stage7-manager-panel"
                  className="flex flex-col gap-5"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Manager Briefing */}
                    <div className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2 border-b border-outline pb-2">
                        <span className="font-mono text-mono-xs font-semibold text-on-surface uppercase">
                          Manager Briefing
                        </span>
                        <span className="font-mono text-mono-xs text-muted uppercase">
                          Source: {story.stage7.narrationSource}
                        </span>
                      </div>
                      <p className="font-body text-[16px] text-on-surface leading-relaxed">
                        {story.stage7.briefingSummary}
                      </p>
                      <div className="flex flex-col gap-1.5">
                        <span className="font-mono text-mono-xs text-muted uppercase font-semibold">
                          Execution Steps
                        </span>
                        <ol className="list-decimal list-inside space-y-1 font-body text-[16px] text-on-surface-muted">
                          {story.stage7.steps.map((s) => (
                            <li key={s.n}>{s.text}</li>
                          ))}
                        </ol>
                      </div>
                    </div>

                    {/* Approval Control (Dashboard + Telegram status + Countdown + Fallback + Result) */}
                    <div className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-3 justify-between">
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2">
                          <span className="font-mono text-mono-xs font-semibold text-on-surface uppercase">
                            Approval &amp; Channels
                          </span>
                          <span className="font-mono text-mono-xs px-2 py-0.5 rounded border border-outline bg-surface text-on-surface uppercase">
                            Telegram:{" "}
                            {telegramEnabled === true
                              ? "ON"
                              : telegramEnabled === false
                              ? "OFF (Dashboard Only)"
                              : "Checking…"}
                          </span>
                        </div>

                        {telegramEnabled !== false &&
                          activeApproval?.telegram_warning && (
                            <div className="p-2.5 rounded border border-signal-orange bg-signal-orange-bg flex items-center justify-between gap-2">
                              <span className="font-mono text-mono-xs text-signal-orange-text">
                                ⚠ {activeApproval.telegram_warning}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleResendTelegram()}
                                disabled={resendingTelegram}
                                className="px-2.5 py-1 rounded border border-signal-orange bg-surface font-mono text-mono-xs text-on-surface uppercase shrink-0"
                              >
                                {resendingTelegram ? "Sending…" : "Resend"}
                              </button>
                            </div>
                          )}

                        {decisionError && (
                          <div className="p-3 rounded border border-veto-red bg-veto-bg text-veto-text font-mono text-mono-xs">
                            {decisionError}
                          </div>
                        )}

                        {/* Pending Approval with 90s countdown + fallback */}
                        {isPendingApproval && activeApproval && activeApproval.briefing_id !== "replay" ? (
                          <div
                            data-testid="stage7-pending-controls"
                            className="p-4 rounded border border-signal-orange bg-signal-orange-bg flex flex-col gap-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-body text-[16px] font-semibold text-on-surface">
                                {!timerArmed
                                  ? dispatchingTelegram
                                    ? "Sending Telegram briefing…"
                                    : "Arming 90s decision timer…"
                                  : "Awaiting human decision"}
                              </span>
                              <span
                                data-testid="stage7-countdown"
                                className={`font-mono text-mono-md font-semibold px-3 py-1 rounded border tabular-nums ${
                                  secondsLeft <= 10 && timerArmed
                                    ? "bg-veto-bg text-veto-text border-veto-red"
                                    : "bg-surface text-signal-orange-text border-signal-orange"
                                }`}
                              >
                                {timerArmed ? `${secondsLeft}s left` : "90s queued"}
                              </span>
                            </div>

                            <p className="font-body text-[16px] text-on-surface-muted">
                              <strong>If no answer:</strong>{" "}
                              {story.stage7.fallbackActionId
                                ? `Agent runs fallback ${story.stage7.fallbackActionId}${
                                    story.stage7.fallbackEmergencyOverride
                                      ? " (emergency override)"
                                      : ""
                                  }.`
                                : story.stage7.fallbackPolicy}
                            </p>

                            <div className="flex flex-wrap gap-3">
                              <button
                                type="button"
                                data-testid="stage7-approve-btn"
                                onClick={() => void handleRespondApproval(true)}
                                disabled={
                                  approvalSubmitting || (timerArmed && secondsLeft <= 0)
                                }
                                className="flex-1 py-2.5 px-4 rounded bg-approved-green text-on-primary font-mono text-mono-sm font-semibold uppercase disabled:opacity-50"
                              >
                                {approvalSubmitting ? "Applying…" : "Approve & Apply"}
                              </button>
                              <button
                                type="button"
                                data-testid="stage7-reject-btn"
                                onClick={() => void handleRespondApproval(false)}
                                disabled={
                                  approvalSubmitting || (timerArmed && secondsLeft <= 0)
                                }
                                className="flex-1 py-2.5 px-4 rounded bg-surface border border-veto-red text-veto-text hover:bg-veto-bg font-mono text-mono-sm font-semibold uppercase disabled:opacity-50"
                              >
                                {story.stage7.fallbackActionId
                                  ? `Reject → ${story.stage7.fallbackActionId}`
                                  : "Reject"}
                              </button>
                            </div>
                          </div>
                        ) : approvalStatus === "approved_executed" ? (
                          <div
                            data-testid="stage7-result-banner"
                            className="p-4 rounded border-2 border-approved-green bg-approved-bg text-approved-text flex flex-col gap-1"
                          >
                            <span className="font-mono text-mono-sm font-semibold uppercase">
                              ✓ Execution Result: Approved &amp; Applied
                            </span>
                            <span className="font-body text-[16px]">
                              Executed {activeApproval?.action_id ?? story.stage6.winner?.actionId} (responded by{" "}
                              {activeApproval?.responded_by ?? "dashboard"}).
                            </span>
                          </div>
                        ) : approvalStatus === "timed_out_fallback_executed" ||
                          approvalStatus === "rejected_fallback_executed" ? (
                          <div
                            data-testid="stage7-result-banner"
                            className="p-4 rounded border-2 border-signal-orange bg-signal-orange-bg text-signal-orange-text flex flex-col gap-1"
                          >
                            <span className="font-mono text-mono-sm font-semibold uppercase">
                              Fallback Executed ({approvalStatus.replace(/_/g, " ")})
                            </span>
                            <span className="font-body text-[16px]">
                              {activeApproval?.message ??
                                `Backup plan ${
                                  activeApproval?.backup_plan_id ??
                                  story.stage7.fallbackActionId ??
                                  "safe hold"
                                } ran automatically.`}
                            </span>
                          </div>
                        ) : approvalStatus === "rejected_rebrief" ? (
                          <div
                            data-testid="stage7-result-banner"
                            className="p-4 rounded border border-signal-orange bg-signal-orange-bg text-signal-orange-text font-body text-[16px]"
                          >
                            Rejected — re-brief issued with backup option.
                          </div>
                        ) : (
                          <div
                            data-testid="stage7-result-banner"
                            className="p-4 rounded border border-approved-green bg-approved-bg text-approved-text flex flex-col gap-1"
                          >
                            <span className="font-mono text-mono-sm font-semibold uppercase">
                              {story.stage6.hasWinner
                                ? "✓ Auto-Executed (No Human Approval Required)"
                                : "Safe Hold Active"}
                            </span>
                            <span className="font-body text-[16px]">
                              {story.stage6.hasWinner
                                ? `${story.stage6.winner?.actionId} affects only Tier-3 / battery controls and was applied automatically after guardrail verification.`
                                : story.stage7.fallbackPolicy}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Before-vs-After Result Cards */}
                  <ResultCards
                    doNothing={story.stage6.doNothing}
                    chosen={executedTile}
                  />
                </div>
              )}
            </div>
          )}

          {/* Small "Details" expander for raw numbers */}
          <details className="border border-outline rounded bg-surface-canvas p-3">
            <summary className="cursor-pointer font-mono text-mono-xs font-semibold text-on-surface uppercase select-none">
              Details (raw numbers &amp; trace data)
            </summary>
            <pre className="mt-2.5 text-xs font-mono text-on-surface-muted whitespace-pre-wrap break-words max-h-56 overflow-y-auto bg-surface border border-outline rounded p-3 tabular-nums">
              {JSON.stringify(
                activeStage === 1
                  ? story.stage1.details
                  : activeStage === 2
                  ? story.stage2.details
                  : activeStage === 3
                  ? story.stage3.details
                  : activeStage === 4
                  ? story.stage4.details
                  : activeStage === 5
                  ? story.stage5.details
                  : activeStage === 6
                  ? story.stage6.details
                  : story.stage7.details,
                null,
                2,
              )}
            </pre>
          </details>
        </section>
      </div>

      {plan?.tiles && (
        <Fullscreen3DModal
          open={fullscreenTileId !== null}
          onClose={() => setFullscreenTileId(null)}
          title={`${story.scenarioLabel} · Simulated Futures`}
          tiles={plan.tiles}
          activeTileId={fullscreenTileId}
          onSelectTileId={(tid) => setFullscreenTileId(tid)}
        />
      )}
    </div>
  );
}

function TileCardStage4({
  tile,
  onInspect,
}: {
  tile: StoryTileSummary;
  onInspect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onInspect}
      className={`text-left p-4 rounded border flex flex-col justify-between gap-2.5 hover:border-cobalt-blue transition-colors duration-state-change ${
        tile.isLive
          ? "border-primary bg-surface-canvas"
          : "border-outline bg-surface"
      }`}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="font-mono text-mono-md font-semibold text-on-surface">
          {tile.actionId}
        </span>
        <div className="flex items-center gap-1.5">
          {tile.isDoNothing && (
            <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-surface-canvas border border-outline text-muted uppercase">
              Baseline
            </span>
          )}
          {!tile.isLive && tile.source === "llm" && (
            <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-surface-canvas border border-cobalt-blue text-cobalt-blue uppercase font-semibold">
              AI
            </span>
          )}
          {tile.isLive && (
            <span className="font-mono text-mono-xs px-2 py-0.5 rounded bg-primary text-on-primary uppercase font-semibold">
              LIVE
            </span>
          )}
        </div>
      </div>
      <p className="font-body text-[16px] text-on-surface leading-snug">
        {tile.oneLineAction}
      </p>
      <span className="font-mono text-mono-xs text-cobalt-blue uppercase">
        ⤢ Tap for 3D Full Screen
      </span>
    </button>
  );
}

function TileCardStage5({
  tile,
  onInspect,
}: {
  tile: StoryTileSummary;
  onInspect: () => void;
}) {
  const passed = tile.verdict === "approved";
  return (
    <button
      type="button"
      onClick={onInspect}
      className={`text-left p-4 rounded border flex flex-col justify-between gap-2.5 hover:border-cobalt-blue transition-colors duration-state-change ${
        passed
          ? "border-approved-green bg-approved-bg/50"
          : "border-veto-red bg-veto-bg/50"
      }`}
    >
      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-mono-md font-semibold text-on-surface">
            {tile.actionId}
          </span>
          <span
            className={`font-mono text-mono-xs px-2.5 py-0.5 rounded border font-semibold uppercase ${
              passed
                ? "bg-approved-bg text-approved-text border-approved-green"
                : "bg-veto-bg text-veto-text border-veto-red"
            }`}
          >
            {passed ? "✓ PASS" : "✕ FAIL"}
          </span>
        </div>
        <div className="font-body text-[15px] font-medium text-on-surface-muted leading-snug">
          {tile.oneLineAction}
        </div>
      </div>
      <p
        className={`font-body text-[16px] leading-snug font-medium ${
          passed ? "text-approved-text" : "text-veto-text"
        }`}
      >
        {tile.physicsReason}
      </p>
      <span className="font-mono text-mono-xs text-cobalt-blue uppercase">
        ⤢ Tap for 3D Full Screen
      </span>
    </button>
  );
}
