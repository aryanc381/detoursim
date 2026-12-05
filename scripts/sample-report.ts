/**
 * Prints the sample site's comparison, for tuning the sample and checking
 * the simulation by eye: `pnpm sample-report`.
 */
import { PlanSchema } from "../lib/plan";
import { SAMPLE_PLAN } from "../lib/sample";
import { type RunResult, compare } from "../lib/sim/simulate";

const plan = PlanSchema.parse(SAMPLE_PLAN);
const started = performance.now();
const { baseline, phases } = compare(plan);
const ms = Math.round(performance.now() - started);

const row = (label: string, r: RunResult) => ({
  plan: label,
  "extra delay (min/veh)": r.avgExtraDelayMin.toFixed(2),
  "worst queue (m)": Math.round(r.worstQueueM),
  at: r.worstQueueAt,
  dir: r.worstQueueDirection,
  "extra commuter-h/day": Math.round(r.extraCommuterHours),
  diverted: r.diverted,
  "alt slower (min)": r.altRoutes.map((a) => `${a.id} ${a.peakExtraMin.toFixed(1)}`).join(", "),
});

const rows = [row("Baseline (no construction)", baseline)];
for (const p of phases) {
  const name = plan.phases.find((phase) => phase.id === p.phaseId)!.name;
  rows.push(row(name, p.withoutDiversions));
  if (p.withDiversions) rows.push(row(`${name} [with diversions]`, p.withDiversions));
}
console.table(rows);
console.log(`${baseline.vehicles} vehicles a day; ${1 + phases.length * 2} runs in ${ms} ms`);
