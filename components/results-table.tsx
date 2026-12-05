"use client";

import type { Plan } from "@/lib/plan";
import type { Comparison, RunResult } from "@/lib/sim/simulate";

/** One row per plan: the baseline, each phase, and each phase with its diversions. */
export function ResultsTable({ plan, comparison }: { plan: Plan; comparison: Comparison }) {
  const directionName = (r: RunResult) =>
    r.worstQueueDirection === "ab"
      ? `${plan.road.fromName} → ${plan.road.toName}`
      : `${plan.road.toName} → ${plan.road.fromName}`;
  const routeName = (id: string) => plan.altRoutes.find((route) => route.id === id)?.name ?? id;

  const rows: { label: string; result: RunResult; baseline?: boolean; diverted?: boolean }[] = [
    { label: "No construction (baseline)", result: comparison.baseline, baseline: true },
  ];
  for (const phase of comparison.phases) {
    const name = plan.phases.find((p) => p.id === phase.phaseId)?.name ?? phase.phaseId;
    rows.push({ label: name, result: phase.withoutDiversions });
    if (phase.withDiversions) {
      rows.push({ label: `${name} + diversions`, result: phase.withDiversions, diverted: true });
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="text-sm border-collapse">
        <thead>
          <tr className="text-left bg-neutral-100">
            {[
              "Plan",
              "Extra delay (min / vehicle)",
              "Worst queue",
              "Extra commuter-hours / day",
              "Vehicles diverted",
              "Alternate routes slower by (worst hour)",
            ].map((heading) => (
              <th key={heading} className="border border-neutral-300 px-2 py-1 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, result, baseline, diverted }) => (
            <tr key={label} className={baseline ? "text-neutral-500" : ""}>
              <td className={`border border-neutral-300 px-2 py-1 ${diverted ? "pl-6" : ""}`}>
                {label}
              </td>
              <td className="border border-neutral-300 px-2 py-1 text-right">
                {baseline ? "—" : result.avgExtraDelayMin.toFixed(2)}
              </td>
              <td className="border border-neutral-300 px-2 py-1">
                {result.worstQueueM < 1
                  ? "none"
                  : `${Math.round(result.worstQueueM).toLocaleString("en-IN")} m at ${result.worstQueueAt}, ${directionName(result)}`}
              </td>
              <td className="border border-neutral-300 px-2 py-1 text-right font-medium">
                {baseline ? "—" : Math.round(result.extraCommuterHours).toLocaleString("en-IN")}
              </td>
              <td className="border border-neutral-300 px-2 py-1 text-right">
                {result.diverted ? result.diverted.toLocaleString("en-IN") : "—"}
              </td>
              <td className="border border-neutral-300 px-2 py-1">
                {result.diverted
                  ? result.altRoutes
                      .filter((route) => route.peakExtraMin >= 0.05)
                      .map((route) => `${routeName(route.id)} +${route.peakExtraMin.toFixed(1)} min`)
                      .join(", ") || "no change"
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-neutral-500 mt-1">
        One simulated weekday, the same traffic for every plan. {comparison.baseline.vehicles.toLocaleString("en-IN")} vehicles
        pass the site. Traffic volumes and the hourly profile are assumptions, not counts.
      </p>
    </div>
  );
}
