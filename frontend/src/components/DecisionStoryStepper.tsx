/**
 * DecisionStoryStepper — Persistent 7-stage horizontal stepper with
 * Back, Next, Pause, and Auto-play (default OFF, 5s/stage when ON).
 */

import { STORY_STAGE_META } from "@/utils/storyNarrator";

interface DecisionStoryStepperProps {
  activeStage: number; // 1..7
  maxAvailableStage?: number; // 7
  autoPlay: boolean;
  autoPlaySecondsLeft?: number;
  replaying?: boolean;
  onSelectStage: (stage: number) => void;
  onBack: () => void;
  onNext: () => void;
  onToggleAutoPlay: () => void;
  onPauseAutoPlay: () => void;
  onReplay: () => void;
}

export function DecisionStoryStepper({
  activeStage,
  maxAvailableStage = 7,
  autoPlay,
  autoPlaySecondsLeft = 5,
  replaying = false,
  onSelectStage,
  onBack,
  onNext,
  onToggleAutoPlay,
  onPauseAutoPlay,
  onReplay,
}: DecisionStoryStepperProps) {
  const canGoBack = activeStage > 1;
  const canGoNext = activeStage < maxAvailableStage;

  return (
    <section
      data-testid="decision-story-stepper"
      aria-label="Decision Story progress"
      className="bg-surface border border-outline rounded p-4 flex flex-col gap-3 shrink-0"
    >
      {/* Top row: 7 horizontal stage pills */}
      <ol className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {STORY_STAGE_META.map((stage) => {
          const isActive = activeStage === stage.n;
          const isCompleted = stage.n < activeStage;
          const isLocked = stage.n > maxAvailableStage;

          return (
            <li key={stage.id}>
              <button
                type="button"
                data-testid={`story-step-${stage.n}`}
                aria-current={isActive ? "step" : undefined}
                disabled={isLocked}
                onClick={() => onSelectStage(stage.n)}
                title={
                  isLocked
                    ? `${stage.title} (coming in Phase 2)`
                    : stage.title
                }
                className={`w-full text-left px-3 py-2.5 rounded border transition-colors duration-state-change flex items-center gap-2 min-h-[48px] ${
                  isActive
                    ? "bg-cobalt-blue text-on-cobalt-blue border-cobalt-blue font-semibold"
                    : isCompleted
                    ? "bg-approved-bg text-approved-text border-approved-green font-medium hover:opacity-90"
                    : isLocked
                    ? "bg-surface-canvas text-muted border-outline opacity-55 cursor-not-allowed"
                    : "bg-surface-canvas text-on-surface border-outline hover:border-primary font-medium"
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-mono-xs font-semibold shrink-0 border ${
                    isActive
                      ? "bg-surface text-cobalt-blue border-surface"
                      : isCompleted
                      ? "bg-approved-green text-on-primary border-approved-green"
                      : "bg-surface text-muted border-outline"
                  }`}
                >
                  {isCompleted ? "✓" : stage.n}
                </span>
                <span className="text-[14px] leading-tight truncate">
                  {stage.title}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Bottom row: Step indicator + Next / Back / Pause / Auto-play */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-outline">
        <div className="flex items-center gap-3">
          <span className="font-mono text-mono-sm font-semibold text-on-surface tabular-nums">
            STAGE {activeStage} OF {maxAvailableStage}
          </span>
          {autoPlay && (
            <span
              data-testid="autoplay-countdown"
              className="font-mono text-mono-xs px-2.5 py-1 rounded bg-signal-orange-bg text-signal-orange-text border border-signal-orange font-semibold tabular-nums"
            >
              Auto-advancing in {autoPlaySecondsLeft}s
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="story-replay-btn"
            onClick={onReplay}
            disabled={replaying}
            title="Re-play this exact decision story from the stored backend trace"
            className="px-3.5 py-2 rounded border border-cobalt-blue bg-surface-canvas text-cobalt-blue hover:bg-cobalt-blue hover:text-on-cobalt-blue font-mono text-mono-sm font-semibold uppercase disabled:opacity-50 transition-colors duration-state-change"
          >
            {replaying ? "Loading Replay…" : "↺ Replay"}
          </button>

          <button
            type="button"
            data-testid="story-back-btn"
            onClick={onBack}
            disabled={!canGoBack}
            className="px-4 py-2 rounded border border-outline bg-surface text-on-surface hover:border-primary font-mono text-mono-sm font-semibold uppercase disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Back
          </button>

          <button
            type="button"
            data-testid="story-next-btn"
            onClick={onNext}
            disabled={!canGoNext}
            className="px-4 py-2 rounded bg-primary text-on-primary border border-primary hover:opacity-90 font-mono text-mono-sm font-semibold uppercase disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>

          <button
            type="button"
            data-testid="story-pause-btn"
            onClick={onPauseAutoPlay}
            disabled={!autoPlay}
            className="px-3.5 py-2 rounded border border-outline bg-surface text-on-surface hover:border-primary font-mono text-mono-sm uppercase disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Pause
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={autoPlay}
            data-testid="story-autoplay-toggle"
            onClick={onToggleAutoPlay}
            className={`px-3.5 py-2 rounded border font-mono text-mono-sm font-semibold uppercase transition-colors duration-state-change ${
              autoPlay
                ? "bg-cobalt-blue text-on-cobalt-blue border-cobalt-blue"
                : "bg-surface-canvas text-on-surface border-outline hover:border-primary"
            }`}
          >
            Auto-play: {autoPlay ? "ON (5s)" : "OFF"}
          </button>
        </div>
      </div>
    </section>
  );
}
