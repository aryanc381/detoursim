import { z } from "zod";
import { DIRECTIONS, type Plan, PlanSchema, VEHICLE_CLASSES } from "./plan";
import { type Comparison, compare } from "./sim/simulate";

/**
 * Changes Gemini may suggest, as AdaTwin does: each is tried on a copy of the
 * plan and measured before it is shown. Only moves a site can really make:
 * the work keeps its lanes and its hours a day, so a suggestion can move the
 * work in time or send traffic elsewhere, never just do less work.
 */
export const SuggestedChangeSchema = z.object({
  op: z.enum(["shiftHours", "addDiversion", "changeDiversion"]),
  phaseId: z.string(),
  /** shiftHours: the new start hour; the length of the work day is kept. */
  start: z.number().int().min(0).max(23).optional(),
  /** changeDiversion: which of the phase's diversions, from 0. */
  diversionIndex: z.number().int().min(0).optional(),
  /** addDiversion / changeDiversion. */
  classes: z.array(z.enum(VEHICLE_CLASSES)).optional(),
  share: z.number().min(0).max(1).optional(),
  altRouteId: z.string().optional(),
  directions: z.array(z.enum(DIRECTIONS)).optional(),
});
export type SuggestedChange = z.infer<typeof SuggestedChangeSchema>;

export const SuggestionSchema = z.object({
  title: z.string(),
  why: z.string(),
  changes: z.array(SuggestedChangeSchema).min(1).max(3),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

const hoursLong = (start: number, end: number) => (end > start ? end - start : 24 - start + end);

/** The plan with the changes made, or why they cannot be. */
export function applyChanges(plan: Plan, changes: SuggestedChange[]): { plan: Plan } | { error: string } {
  const draft = structuredClone(plan);
  for (const change of changes) {
    const phase = draft.phases.find((p) => p.id === change.phaseId);
    if (!phase) return { error: `No phase ${change.phaseId}` };
    if (change.op === "shiftHours") {
      if (change.start === undefined) return { error: "shiftHours needs a start" };
      const length = hoursLong(phase.hours.start, phase.hours.end);
      if (length >= 24) return { error: "All-day work cannot move" };
      const end = (change.start + length) % 24 || 24;
      // Diversions that followed the work hours follow them again.
      for (const rule of phase.diversions) {
        if (rule.hours.start === phase.hours.start && rule.hours.end === phase.hours.end) {
          rule.hours = { start: change.start, end };
        }
      }
      phase.hours = { start: change.start, end };
    } else if (change.op === "addDiversion") {
      const route = draft.altRoutes.find((r) => r.id === change.altRouteId) ?? draft.altRoutes[0];
      if (!route) return { error: "No alternate route to divert to" };
      phase.diversions.push({
        id: `s${Math.random().toString(36).slice(2, 8)}`,
        classes: change.classes?.length ? change.classes : ["truck"],
        share: change.share ?? 1,
        altRouteId: route.id,
        directions: change.directions?.length ? change.directions : ["ab"],
        hours: { ...phase.hours },
      });
    } else {
      const rule = phase.diversions[change.diversionIndex ?? 0];
      if (!rule) return { error: "No such diversion" };
      if (change.share !== undefined) rule.share = change.share;
      if (change.classes?.length) rule.classes = change.classes;
      if (change.directions?.length) rule.directions = change.directions;
      if (change.altRouteId && draft.altRoutes.some((r) => r.id === change.altRouteId)) rule.altRouteId = change.altRouteId;
    }
  }
  const parsed = PlanSchema.safeParse(draft);
  return parsed.success ? { plan: parsed.data } : { error: parsed.error.issues[0]?.message ?? "Invalid plan" };
}

/** The number a suggestion is judged by: extra commuter-hours a day, over all phases as planned. */
export function totalHours(comparison: Comparison): number {
  return comparison.phases.reduce((sum, p) => sum + (p.withDiversions ?? p.withoutDiversions).extraCommuterHours, 0);
}

export interface Measured {
  suggestion: Suggestion;
  plan?: Plan;
  hours?: number;
  error?: string;
}

/** Each suggestion tried on its own copy of the plan. */
export function measure(plan: Plan, suggestions: Suggestion[]): Measured[] {
  return suggestions.map((suggestion) => {
    const applied = applyChanges(plan, suggestion.changes);
    if ("error" in applied) return { suggestion, error: applied.error };
    return { suggestion, plan: applied.plan, hours: totalHours(compare(applied.plan)) };
  });
}

/** What the model reads: the plan and how each phase did. */
export function digest(plan: Plan, comparison: Comparison) {
  return {
    plan,
    results: comparison.phases.map((p) => {
      const r = p.withDiversions ?? p.withoutDiversions;
      return {
        phaseId: p.phaseId,
        extraCommuterHours: Math.round(r.extraCommuterHours),
        avgExtraDelayMin: Math.round(r.avgExtraDelayMin * 100) / 100,
        worstQueueM: Math.round(r.worstQueueM),
        worstQueueAt: r.worstQueueAt,
        worstQueueDirection: r.worstQueueDirection,
        peakHour: r.peakHour,
        diverted: r.diverted,
        altRoutesPeakExtraMin: r.altRoutes.map((a) => ({ id: a.id, min: Math.round(a.peakExtraMin * 10) / 10 })),
      };
    }),
  };
}
