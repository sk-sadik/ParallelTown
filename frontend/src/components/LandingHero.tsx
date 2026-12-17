/**
 * LandingHero — First screen after the boot loader.
 *
 * Presents the one-line thesis, the 4-step "How it works" strip
 * (Detect -> Simulate 8 futures -> Physics verifies -> Human approves),
 * and a big "Start demo" CTA that launches the preset Storm scenario directly
 * into the Decision Story.
 */

import { useState } from "react";
import { api } from "@/api/client";
import { useAppStore } from "@/state/store";
import { useFlowStore } from "@/state/flowStore";

interface LandingHeroProps {
  onDismiss: () => void;
}

const HOW_IT_WORKS = [
  { n: "01", title: "Detect", desc: "Spot storm, heatwave, fault, or outage risk" },
  { n: "02", title: "Simulate 8 futures", desc: "Rehearse candidate actions over 15 minutes" },
  { n: "03", title: "Physics verifies", desc: "Guardrail blocks any thermal, line, or water breach" },
  { n: "04", title: "Human approves", desc: "Manager signs off via dashboard or Telegram" },
] as const;

export function LandingHero({ onDismiss }: LandingHeroProps) {
  const { setState, setPlan, setBriefing, setActiveApproval, setActiveRoute } =
    useAppStore((s) => ({
      setState: s.setState,
      setPlan: s.setPlan,
      setBriefing: s.setBriefing,
      setActiveApproval: s.setActiveApproval,
      setActiveRoute: s.setActiveRoute,
    }));

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartDemo = async () => {
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      const freshState = await api.postReset({
        scenario_id: "storm",
        start_hour: 17.13,
        seed: 42,
      });
      setState(freshState);

      const evRes = await api.postEvent({
        text: "create a storm",
        confirmed: true,
        defer_telegram: true,
      });
      if (evRes.briefing) {
        setBriefing(evRes.briefing);
      }
      if (evRes.plan) {
        setPlan(evRes.plan);
        useFlowStore.setState({ briefing: evRes.briefing ?? null });
        useFlowStore.getState().setThinking(evRes.plan, freshState.timestamp_sim_min ?? 0);
        useFlowStore.getState().setStoryAutoPlay(false);
        useFlowStore.getState().setStoryStage(1);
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
      setActiveRoute("decision-story");
      onDismiss();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not reach backend to start Storm demo",
      );
      setStarting(false);
    }
  };

  return (
    <div
      data-testid="landing-hero"
      className="fixed inset-0 z-[80] bg-surface-canvas text-on-surface flex items-center justify-center p-6 overflow-y-auto"
    >
      <div className="max-w-5xl w-full bg-surface border border-outline rounded p-8 md:p-12 flex flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/paralleltown-logo.svg"
              alt="ParallelTown logo"
              className="w-8 h-8 rounded-sm"
            />
            <span className="font-mono text-mono-md font-semibold tracking-wider uppercase text-cobalt-blue">
              PARALLELTOWN · AEGISGRID TWIN
            </span>
          </div>
          <span className="font-mono text-mono-xs px-3 py-1 rounded border border-outline bg-surface-canvas text-muted uppercase">
            Microgrid Digital Twin
          </span>
        </div>

        <div className="flex flex-col gap-4">
          <h1 className="font-headline text-3xl md:text-4xl font-semibold text-on-surface leading-tight">
            AI that rehearses 8 futures for a town in crisis, and only acts on the one the physics engine proves safe.
          </h1>
        </div>

        {/* 4-step How it works strip */}
        <div
          data-testid="how-it-works-strip"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {HOW_IT_WORKS.map((step) => (
            <div
              key={step.n}
              className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-1.5"
            >
              <span className="font-mono text-mono-xs font-semibold text-cobalt-blue">
                STEP {step.n}
              </span>
              <span className="font-headline text-lg font-semibold text-on-surface">
                {step.title}
              </span>
              <span className="font-body text-[16px] text-on-surface-muted leading-snug">
                {step.desc}
              </span>
            </div>
          ))}
        </div>

        {error && (
          <div className="p-4 rounded border border-veto-red bg-veto-bg text-veto-text font-body text-[16px] flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => {
                setActiveRoute("playground");
                onDismiss();
              }}
              className="px-3 py-1.5 rounded bg-surface border border-veto-red text-on-surface font-mono text-mono-xs uppercase"
            >
              Open Playground Anyway
            </button>
          </div>
        )}

        {starting ? (
          <div
            data-testid="landing-demo-loading"
            className="p-5 rounded border border-cobalt-blue bg-surface-canvas flex flex-col gap-3"
          >
            <div className="font-mono text-mono-sm font-semibold text-cobalt-blue uppercase">
              Starting Severe Storm scenario &amp; rehearsing 8 futures…
            </div>
            <div className="h-3.5 w-3/4 bg-surface-muted rounded animate-pulse" />
            <div className="h-3.5 w-1/2 bg-surface-muted rounded animate-pulse" />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              data-testid="landing-start-demo-btn"
              onClick={() => void handleStartDemo()}
              className="px-8 py-4 rounded bg-cobalt-blue text-on-cobalt-blue hover:opacity-90 font-mono text-lg font-semibold uppercase tracking-wider transition-opacity"
            >
              Start demo →
            </button>
            <button
              type="button"
              data-testid="landing-open-playground-btn"
              onClick={() => {
                setActiveRoute("playground");
                onDismiss();
              }}
              className="px-6 py-4 rounded border border-outline bg-surface-canvas text-on-surface hover:border-primary font-mono text-mono-sm font-semibold uppercase"
            >
              Open Playground
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
