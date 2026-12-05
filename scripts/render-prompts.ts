/** Prints the video prompt for each sample phase: `pnpm tsx scripts/render-prompts.ts`. */
import { buildRenderPrompt } from "../lib/render-prompt";
import { SAMPLE_PLAN } from "../lib/sample";
import { compare } from "../lib/sim/simulate";

const { phases } = compare(SAMPLE_PLAN);
for (const p of phases) {
  const phase = SAMPLE_PLAN.phases.find((x) => x.id === p.phaseId)!;
  const result = p.withDiversions ?? p.withoutDiversions;
  const r = buildRenderPrompt(SAMPLE_PLAN, phase, result, Boolean(p.withDiversions));
  console.log(`=== ${phase.name}${p.withDiversions ? " + diversions" : ""} (hour ${r.hour}, queue ${Math.round(r.queueM)} m)\n${r.prompt}\n`);
}
