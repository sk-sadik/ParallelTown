/**
 * ResultCards — Before-vs-after comparison ("Do nothing" vs "Chosen plan")
 * for Energy Not Served, Battery Use, and Worst-Case Hotspot, plus the
 * protected Tier-1 critical loads banner.
 */

import type { StoryTileSummary } from "@/utils/storyNarrator";

interface ResultCardsProps {
  doNothing: StoryTileSummary | null;
  chosen: StoryTileSummary | null;
}

function formatDelta(
  before: number,
  after: number,
  unit: string,
  decimals: number,
  lowerIsBetter: boolean,
): { text: string; tone: "good" | "bad" | "neutral" } {
  const diff = after - before;
  if (Math.abs(diff) < Math.pow(10, -(decimals + 1))) {
    return { text: `→ No change (0 ${unit})`, tone: "neutral" };
  }
  const isDown = diff < 0;
  const arrow = isDown ? "↓" : "↑";
  const sign = diff > 0 ? "+" : "";
  const good = lowerIsBetter ? isDown : !isDown;
  return {
    text: `${arrow} ${sign}${diff.toFixed(decimals)} ${unit}`,
    tone: good ? "good" : "bad",
  };
}

export function ResultCards({ doNothing, chosen }: ResultCardsProps) {
  if (!doNothing && !chosen) return null;

  const beforeEns = doNothing?.ensKwh ?? 0;
  const afterEns = chosen?.ensKwh ?? beforeEns;
  const ensDelta = formatDelta(beforeEns, afterEns, "kWh", 1, true);

  const beforeBatt = doNothing?.batteryKwh ?? 0;
  const afterBatt = chosen?.batteryKwh ?? beforeBatt;
  const battDiff = afterBatt - beforeBatt;
  const battDeltaText =
    Math.abs(battDiff) < 0.05
      ? "→ 0.0 kWh change"
      : battDiff > 0
      ? `↑ +${battDiff.toFixed(1)} kWh dispatched`
      : `↓ ${battDiff.toFixed(1)} kWh`;

  const beforeHotspot = doNothing?.worstHotspotC ?? 0;
  const afterHotspot = chosen?.worstHotspotC ?? beforeHotspot;
  const hotspotDelta = formatDelta(beforeHotspot, afterHotspot, "°C", 1, true);

  const cards = [
    {
      label: "Energy Not Served",
      before: `${beforeEns.toFixed(1)} kWh`,
      after: chosen ? `${afterEns.toFixed(1)} kWh` : "Hold / Escalate",
      deltaText: chosen ? ensDelta.text : "Unmitigated shortfall",
      tone: chosen ? ensDelta.tone : "bad",
    },
    {
      label: "Battery Use (15 min)",
      before: `${beforeBatt.toFixed(1)} kWh`,
      after: chosen ? `${afterBatt.toFixed(1)} kWh` : "0.0 kWh",
      deltaText: battDeltaText,
      tone: "neutral" as const,
    },
    {
      label: "Worst-Case Hotspot",
      before: `${beforeHotspot.toFixed(1)} °C`,
      after: chosen ? `${afterHotspot.toFixed(1)} °C` : `${beforeHotspot.toFixed(1)} °C`,
      deltaText: chosen
        ? `${hotspotDelta.text} (limit 105 °C)`
        : "Exceeds safe bounds",
      tone:
        chosen && afterHotspot <= 105
          ? hotspotDelta.tone === "bad"
            ? "neutral"
            : "good"
          : "bad",
    },
  ];

  return (
    <section
      data-testid="result-comparison-cards"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-mono-xs font-semibold text-muted uppercase">
          Before vs After Comparison (Do Nothing vs Chosen Plan)
        </span>
        {chosen && (
          <span className="font-mono text-mono-xs text-cobalt-blue font-semibold">
            {chosen.actionId}: {chosen.oneLineAction}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {cards.map((c) => (
          <div
            key={c.label}
            className="p-4 rounded border border-outline bg-surface-canvas flex flex-col gap-2.5"
          >
            <div className="font-mono text-mono-xs font-semibold text-muted uppercase">
              {c.label}
            </div>
            <div className="grid grid-cols-2 gap-2 items-end tabular-nums">
              <div className="flex flex-col">
                <span className="font-mono text-mono-xs text-muted">
                  Do nothing
                </span>
                <span className="font-mono text-lg font-semibold text-on-surface-muted">
                  {c.before}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="font-mono text-mono-xs text-cobalt-blue font-semibold">
                  Chosen plan
                </span>
                <span className="font-mono text-lg font-semibold text-on-surface">
                  {c.after}
                </span>
              </div>
            </div>
            <div
              className={`font-mono text-mono-xs px-2.5 py-1 rounded border font-semibold w-fit ${
                c.tone === "good"
                  ? "bg-approved-bg text-approved-text border-approved-green"
                  : c.tone === "bad"
                  ? "bg-veto-bg text-veto-text border-veto-red"
                  : "bg-surface text-on-surface border-outline"
              }`}
            >
              {c.deltaText}
            </div>
          </div>
        ))}
      </div>

      <div
        data-testid="protected-critical-loads-line"
        className="px-4 py-2.5 rounded border border-approved-green bg-approved-bg font-body text-[16px] font-medium text-approved-text"
      >
        Protected critical loads: hospital on its own generator, Tier 1 never curtailed.
      </div>
    </section>
  );
}
