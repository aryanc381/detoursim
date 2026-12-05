"use client";

import { useT } from "@/lib/i18n/client";
import type { Plan } from "@/lib/plan";
import type { Comparison, RunResult } from "@/lib/sim/simulate";

/**
 * One row per plan: the baseline, each phase, and each phase with its
 * diversions. Drawn as a station display board: navy, with the number that
 * decides a plan, extra commuter-hours, in metro pink.
 */
export function ResultsTable({ plan, comparison }: { plan: Plan; comparison: Comparison }) {
  const t = useT();
  const directionName = (r: RunResult) =>
    r.worstQueueDirection === "ab"
      ? `${plan.road.fromName} → ${plan.road.toName}`
      : `${plan.road.toName} → ${plan.road.fromName}`;
  const routeName = (id: string) => plan.altRoutes.find((route) => route.id === id)?.name ?? id;

  const rows: { label: string; result: RunResult; baseline?: boolean; diverted?: boolean }[] = [
    { label: t("No construction"), result: comparison.baseline, baseline: true },
  ];
  for (const phase of comparison.phases) {
    const name = plan.phases.find((p) => p.id === phase.phaseId)?.name ?? phase.phaseId;
    rows.push({ label: name, result: phase.withoutDiversions });
    if (phase.withDiversions) {
      rows.push({ label: t("with its diversions"), result: phase.withDiversions, diverted: true });
    }
  }

  const cell = "px-4 py-3 align-top";
  const number = `${cell} text-right tabular-nums`;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-[22px] border border-ink bg-ink text-paper shadow-[4px_4px_0_0_var(--metro-pink)]">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-white/15 text-left text-[13px] text-sky">
              <th className={`${cell} font-medium`}>{t("Plan")}</th>
              <th className={`${cell} text-right font-medium`}>{t("Extra commuter-hours a day")}</th>
              <th className={`${cell} text-right font-medium`}>{t("Extra delay per vehicle")}</th>
              <th className={`${cell} font-medium`}>{t("Worst queue")}</th>
              <th className={`${cell} text-right font-medium`}>{t("Vehicles diverted")}</th>
              <th className={`${cell} font-medium`}>{t("Alternate routes, worst hour")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, result, baseline, diverted }, i) => (
              <tr
                key={`${i}-${label}`}
                className={`${diverted ? "" : "border-t border-white/10"} ${baseline ? "text-paper/55" : ""}`}
              >
                <td className={`${cell} ${diverted ? "pl-9 text-sky" : "font-medium"}`}>
                  {diverted && (
                    <span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-line-blue align-middle" />
                  )}
                  {label}
                </td>
                <td className={`${number} text-lg font-semibold ${baseline ? "" : "text-metro-pink"}`}>
                  {baseline ? "—" : Math.round(result.extraCommuterHours).toLocaleString("en-IN")}
                </td>
                <td className={number}>{baseline ? "—" : t("{n} min", { n: result.avgExtraDelayMin.toFixed(2) })}</td>
                <td className={cell}>
                  {result.worstQueueM < 1 ? (
                    t("None")
                  ) : (
                    <>
                      <span className="font-semibold whitespace-nowrap tabular-nums">
                        {Math.round(result.worstQueueM).toLocaleString("en-IN")} m
                      </span>{" "}
                      <span className="text-paper/70">
                        {t("at {time}, {direction}", { time: result.worstQueueAt, direction: directionName(result) })}
                      </span>
                    </>
                  )}
                </td>
                <td className={number}>{result.diverted ? result.diverted.toLocaleString("en-IN") : "—"}</td>
                <td className={cell}>
                  {result.diverted
                    ? result.altRoutes
                        .filter((route) => route.peakExtraMin >= 0.05)
                        .map((route) => `${routeName(route.id)} +${t("{n} min", { n: route.peakExtraMin.toFixed(1) })}`)
                        .join(", ") || t("No slower")
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="max-w-[70ch] text-xs text-ink-soft">
        {t("One simulated weekday with the same traffic for every plan: {vehicles} vehicles pass the site. Traffic volumes and the hourly profile are assumptions, not counts.", { vehicles: comparison.baseline.vehicles.toLocaleString("en-IN") })}
      </p>
    </div>
  );
}
