"use client";

import { useMemo, useRef, useState } from "react";
import { RenderPanel } from "@/components/render-panel";
import { useT } from "@/lib/i18n/client";
import type { Phase, Plan } from "@/lib/plan";
import { buildRenderPrompt } from "@/lib/render-prompt";
import type { Comparison, RunResult } from "@/lib/sim/simulate";

interface Option {
  key: string;
  label: string;
  phase: Phase;
  result: RunResult;
  diverted: boolean;
}

const hours = (n: number) => Math.round(n).toLocaleString("en-IN");

/**
 * Two ways of doing the work, side by side: each with its video and the
 * number that decides between them. Opens on the worst and the best plan.
 */
export function CompareClips({
  plan,
  comparison,
  siteId,
  unsaved,
}: {
  plan: Plan;
  comparison: Comparison;
  siteId?: string;
  unsaved: boolean;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);

  const options = useMemo(() => {
    const list: Option[] = [];
    for (const run of comparison.phases) {
      const phase = plan.phases.find((p) => p.id === run.phaseId);
      if (!phase) continue;
      list.push({ key: `${phase.id}:n`, label: phase.name, phase, result: run.withoutDiversions, diverted: false });
      if (run.withDiversions) {
        list.push({
          key: `${phase.id}:d`,
          label: `${phase.name}, ${t("with its diversions")}`,
          phase,
          result: run.withDiversions,
          diverted: true,
        });
      }
    }
    return list;
  }, [plan, comparison, t]);

  const byHours = [...options].sort((a, b) => b.result.extraCommuterHours - a.result.extraCommuterHours);
  const [chosen, setChosen] = useState<[string | null, string | null]>([null, null]);
  const left = options.find((o) => o.key === chosen[0]) ?? byHours[0];
  const right = options.find((o) => o.key === chosen[1]) ?? byHours[byHours.length - 1];
  if (!left || !right || options.length < 2) return null;

  const playBoth = () => {
    for (const video of box.current?.querySelectorAll("video") ?? []) {
      video.currentTime = 0;
      void video.play();
    }
  };

  const column = (option: Option, side: 0 | 1) => (
    <div className="flex min-w-0 flex-col gap-3">
      <select
        aria-label={side === 0 ? t("Left") : t("Right")}
        value={option.key}
        onChange={(event) =>
          setChosen((current) => (side === 0 ? [event.target.value, current[1]] : [current[0], event.target.value]))
        }
        className="w-full"
      >
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
      <RenderPanel
        compact
        siteId={siteId}
        unsaved={unsaved}
        phaseId={option.phase.id}
        prompt={buildRenderPrompt(plan, option.phase, option.result, option.diverted).prompt}
      />
      <div className="flex items-baseline gap-3">
        <span className="font-display text-5xl leading-none text-line-pink tabular-nums">
          {hours(option.result.extraCommuterHours)}
        </span>
        <span className="text-sm text-ink-soft">{t("extra commuter-hours a day")}</span>
      </div>
      <p className="text-sm text-ink-soft tabular-nums">
        {option.result.worstQueueM < 1
          ? t("No queue")
          : t("Worst queue {m} m at {time}", {
              m: Math.round(option.result.worstQueueM).toLocaleString("en-IN"),
              time: option.result.worstQueueAt,
            })}
      </p>
    </div>
  );

  const saved = left.result.extraCommuterHours - right.result.extraCommuterHours;
  return (
    <section aria-labelledby="compare-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h2 id="compare-title" className="font-display text-[1.75rem] leading-tight">
            {t("Side by side")}
          </h2>
          <p className="mt-1 max-w-[62ch] text-sm text-ink-soft">
            {t("The same work done two ways, each at its worst hour. Pick any two plans.")}
          </p>
        </div>
        <button type="button" className="btn-ink ml-auto" onClick={playBoth}>
          {t("Play both from the start")}
        </button>
      </div>
      <div ref={box} className="grid gap-6 md:grid-cols-2">
        {column(left, 0)}
        {column(right, 1)}
      </div>
      {Math.abs(saved) >= 1 && (
        <p className="w-fit rounded-[22px] border border-ink bg-ink px-5 py-3 text-paper shadow-[4px_4px_0_0_var(--metro-pink)] tabular-nums">
          {saved > 0
            ? t("{diff} fewer commuter-hours a day on the right", { diff: hours(saved) })
            : t("{diff} fewer commuter-hours a day on the left", { diff: hours(-saved) })}
        </p>
      )}
    </section>
  );
}
