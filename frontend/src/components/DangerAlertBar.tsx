/**
 * DangerAlertBar — Danger Theme alert banner + Web Audio siren control.
 *
 * Activates automatically whenever live MicrogridState / Plan / PendingApproval
 * enters a danger or warning condition. Plays the synthesized alert siren unless
 * muted by the operator.
 */

import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/state/store";
import { useFlowStore } from "@/state/flowStore";
import { assessGridDanger } from "@/utils/dangerAlert";
import { sirenAudio } from "@/utils/sirenAudio";

export function DangerAlertBar() {
  const { state, appPlan, activeApproval, sirenMuted, setSirenMuted } =
    useAppStore((s) => ({
      state: s.state,
      appPlan: s.plan,
      activeApproval: s.activeApproval,
      sirenMuted: s.sirenMuted,
      setSirenMuted: s.setSirenMuted,
    }));
  const flowPlan = useFlowStore((s) => s.plan);
  const plan = flowPlan ?? appPlan;

  const danger = useMemo(
    () => assessGridDanger(state, plan, activeApproval),
    [state, plan, activeApproval],
  );

  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (!danger.isDanger || sirenMuted) {
      sirenAudio.stop();
      setAudioBlocked(false);
      return;
    }

    const started = sirenAudio.start();
    if (!started || sirenAudio.isContextSuspended()) {
      setAudioBlocked(true);
    } else {
      setAudioBlocked(false);
    }

    return () => {
      sirenAudio.stop();
    };
  }, [danger.isDanger, danger.severity, sirenMuted]);

  // Unlock AudioContext on any user gesture if browser blocked autoplay
  useEffect(() => {
    if (!danger.isDanger || sirenMuted || !audioBlocked) return;
    const unlock = () => {
      const ok = sirenAudio.start();
      if (ok && !sirenAudio.isContextSuspended()) {
        setAudioBlocked(false);
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [danger.isDanger, sirenMuted, audioBlocked]);

  if (!danger.isDanger) return null;

  const isCritical = danger.severity === "critical";

  return (
    <div
      role="alert"
      data-testid="danger-alert-bar"
      className={`px-5 py-2.5 border-b-2 flex flex-wrap items-center justify-between gap-3 shrink-0 ${
        isCritical
          ? "bg-veto-text text-on-primary border-veto-red"
          : "bg-warn-amber text-on-primary border-signal-orange"
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {/* Flashing Siren Beacon */}
        <span
          aria-hidden="true"
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border border-on-primary/50 ${
            isCritical ? "bg-veto-red danger-beacon-blink" : "bg-signal-orange"
          }`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 18v-6a5 5 0 0 1 10 0v6" />
            <path d="M5 21h14" />
            <path d="M12 2v2" />
            <path d="M4.2 5.2l1.4 1.4" />
            <path d="M19.8 5.2l-1.4 1.4" />
          </svg>
        </span>

        <div className="min-w-0 flex flex-col">
          <div className="font-mono text-mono-sm font-semibold uppercase tracking-wide flex flex-wrap items-center gap-2">
            <span>{isCritical ? "EMERGENCY DANGER ALERT" : "GRID WARNING"}</span>
            <span className="opacity-85">·</span>
            <span className="truncate">{danger.reasons[0]}</span>
          </div>
          {danger.reasons.length > 1 && (
            <div className="font-mono text-mono-xs opacity-90 truncate">
              {danger.reasons.slice(1).join(" · ")}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {audioBlocked && !sirenMuted && (
          <button
            type="button"
            onClick={() => {
              sirenAudio.start();
              setAudioBlocked(false);
            }}
            className="px-3 py-1 rounded bg-on-primary text-veto-text font-mono text-mono-xs font-semibold uppercase"
          >
            Enable Siren Audio
          </button>
        )}
        <button
          type="button"
          data-testid="siren-mute-btn"
          onClick={() => setSirenMuted(!sirenMuted)}
          className="px-3 py-1 rounded border border-on-primary/70 bg-primary/30 hover:bg-primary/50 text-on-primary font-mono text-mono-xs font-semibold uppercase"
        >
          {sirenMuted ? "Unmute Siren" : "Mute Siren"}
        </button>
      </div>
    </div>
  );
}
