/**
 * TelegramToggle — the single switch for outbound Telegram notifications.
 *
 * The backend starts with Telegram OFF (`AEGIS_TELEGRAM_ENABLED` default 0), so
 * opening a deployed site never messages the manager on its own. The switch is
 * global to the backend and disabled when no bot credentials are configured.
 *
 * The displayed state is re-read from the backend every few seconds, so the
 * label can never drift from what the backend will actually do (another tab,
 * another admin, or a backend restart all show up within one poll).
 *
 * The dashboard stays the decision surface either way: approvals, the 90 s
 * timeout fallback and the simulation are unaffected when Telegram is off.
 */

import { useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { useAppStore } from "@/state/store";

const STATUS_POLL_MS = 5000;

export function TelegramToggle({
  variant = "compact",
  pollMs = STATUS_POLL_MS,
}: {
  variant?: "compact" | "panel";
  /** How often to re-read the authoritative switch (tests shorten it). */
  pollMs?: number;
}) {
  const telegramEnabled = useAppStore((s) => s.telegramEnabled);
  const setTelegramEnabled = useAppStore((s) => s.setTelegramEnabled);

  const [configured, setConfigured] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sends, setSends] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<number | null>(null);

  // Keep the last values in refs so the polling closure never goes stale.
  const savingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    const load = async () => {
      try {
        const res = await api.getTelegramStatus();
        if (!mountedRef.current || savingRef.current) return;
        setConfigured(res.configured);
        setTelegramEnabled(res.enabled);
        setSends(typeof res.sends === "number" ? res.sends : null);
        setBlocked(typeof res.blocked === "number" ? res.blocked : null);
      } catch {
        /* backend unreachable: keep the last known state, do not fake a flip */
      }
    };

    void load();
    const timer = window.setInterval(() => {
      if (!savingRef.current) void load();
    }, pollMs);

    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
    };
  }, [setTelegramEnabled, pollMs]);

  const on = telegramEnabled === true;
  const known = configured !== null && telegramEnabled !== null;
  const canToggle = configured === true && known && !saving;

  const toggle = async () => {
    if (!canToggle || telegramEnabled === null) return;
    const previous = telegramEnabled;
    const next = !previous;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setTelegramEnabled(next); // optimistic
    try {
      const res = await api.postNotifyTelegram(next);
      setTelegramEnabled(res.enabled);
      setSends(typeof res.sends === "number" ? res.sends : null);
      setBlocked(typeof res.blocked === "number" ? res.blocked : null);
    } catch (err) {
      setTelegramEnabled(previous);
      setError(
        err instanceof Error ? err.message : "Could not change the Telegram switch",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const label = !known
    ? "TELEGRAM: …"
    : configured === false
    ? "TELEGRAM: NOT CONFIGURED"
    : on
    ? "TELEGRAM: ON"
    : "TELEGRAM: OFF";

  const counters =
    sends === null && blocked === null
      ? ""
      : ` (sent ${sends ?? 0} · blocked ${blocked ?? 0})`;

  const title = !known
    ? "Checking Telegram status…"
    : configured === false
    ? "No Telegram bot token / chat id configured on the backend"
    : on
    ? `Manager briefings are sent to Telegram${counters}. Click to switch off.`
    : `Telegram notifications are off — approve in this dashboard${counters}. Click to switch on.`;

  const button = (
    <button
      type="button"
      data-testid="telegram-toggle"
      role="switch"
      aria-checked={on}
      aria-label="Telegram notifications"
      title={error ?? title}
      onClick={() => void toggle()}
      disabled={!canToggle}
      className={`flex items-center gap-2 px-2.5 py-1 border rounded font-mono text-mono-xs uppercase whitespace-nowrap transition-colors duration-state-change ${
        on
          ? "border-approved-green bg-approved-bg text-approved-text"
          : "border-outline bg-surface text-muted"
      } ${canToggle ? "hover:border-primary cursor-pointer" : "opacity-60 cursor-not-allowed"}`}
    >
      <span
        aria-hidden="true"
        className={`relative inline-block w-7 h-3.5 rounded-full border ${
          on ? "bg-approved-green border-approved-green" : "bg-surface-muted border-outline"
        }`}
      >
        <span
          className={`absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full transition-all duration-state-change ${
            on ? "right-0.5 bg-white" : "left-0.5 bg-muted"
          }`}
        />
      </span>
      <span>{saving ? "SAVING…" : label}</span>
      {error && <span aria-hidden="true">⚠</span>}
    </button>
  );

  if (variant === "compact") return button;

  return (
    <div className="flex flex-col gap-2" data-testid="telegram-toggle-panel">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-mono-xs font-semibold text-on-surface uppercase">
            Outbound Telegram notifications
          </span>
          <span className="font-body text-body-sm text-on-surface-muted max-w-md">
            Off by default. When off, no briefings, re-briefs or status edits are
            sent — dashboard approvals and the 90 s timeout fallback still run.
          </span>
          <span className="font-mono text-mono-xs text-muted tabular-nums">
            Sent since boot: {sends ?? "—"} · blocked by switch: {blocked ?? "—"}
          </span>
        </div>
        <div className="shrink-0">{button}</div>
      </div>
      {error && (
        <div className="font-mono text-mono-xs text-veto-text" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
