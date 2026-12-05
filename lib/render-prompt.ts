import { DIRECTIONS, type Phase, type Plan, coversHour } from "./plan";
import type { RunResult } from "./sim/simulate";

/**
 * The text Gemini Omni animates the site photo with, built from what the
 * simulation measured. Deterministic: the same plan and result give the same
 * prompt, so a saved clip is found again by the prompt's hash.
 */
export interface RenderPrompt {
  prompt: string;
  /** The hour the clip shows. */
  hour: number;
  /** Longest queue in that hour, either direction, in metres. */
  queueM: number;
}

const congestion = (queueM: number) =>
  queueM < 50
    ? "flowing freely with no queue"
    : queueM < 200
      ? `slow, with a short queue of about ${Math.round(queueM / 10) * 10} metres before the barricades`
      : queueM < 500
        ? `heavily congested, with a queue of about ${Math.round(queueM / 50) * 50} metres before the barricades`
        : `at a near standstill, with a queue stretching ${Math.round(queueM / 100) * 100} metres back from the barricades`;

const lighting = (hour: number) =>
  hour >= 6 && hour < 17 ? "daylight" : hour >= 17 && hour < 19 ? "evening light" : "night, with street lights on";

const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function buildRenderPrompt(
  plan: Plan,
  phase: Phase,
  result: RunResult,
  withDiversions: boolean,
): RenderPrompt {
  // The worst hour if work is under way then, else the first hour of work.
  const hour = coversHour(phase.hours, result.peakHour) ? result.peakHour : phase.hours.start;

  let queueM = 0;
  for (const direction of DIRECTIONS) {
    const minutes = result.queueByMinute[direction].subarray(hour * 60, hour * 60 + 60);
    for (const value of minutes) queueM = Math.max(queueM, value);
  }

  const closures = DIRECTIONS.filter((d) => phase.closedLanes[d] > 0).map(
    (d) =>
      `${phase.closedLanes[d]} of the ${plan.road.lanes[d]} lanes for traffic moving ${d === "ab" ? "away from" : "towards"} the camera`,
  );

  // Vehicle classes sent away entirely at this hour leave the scene.
  const gone = new Set<string>();
  if (withDiversions) {
    for (const rule of phase.diversions) {
      if (rule.share >= 0.99 && coversHour(rule.hours, hour)) rule.classes.forEach((c) => gone.add(c));
    }
  }
  const mix = plan.demand.mix;
  const present = [
    mix.twoWheeler > 0 && !gone.has("twoWheeler") && "two-wheelers",
    mix.car > 0 && !gone.has("car") && "cars and auto-rickshaws",
    mix.bus >= 0.02 && !gone.has("bus") && "city buses",
    mix.truck >= 0.02 && !gone.has("truck") && "trucks",
  ].filter(Boolean);

  const lines = [
    "Fixed camera at exactly this viewpoint; keep the road, buildings, structures and framing of the photo unchanged.",
    `Animate realistic traffic on this road in Pune, India at ${clock(hour)}, ${lighting(hour)}.`,
    closures.length > 0
      ? `Road construction: ${closures.join(" and ")} are closed off by orange-and-white barricades, with construction work behind them; no vehicle drives in a closed lane.`
      : "All lanes are open.",
    `Traffic is ${congestion(queueM)}.`,
    `Vehicles: ${present.length ? present.join(", ") : "light traffic"}${gone.has("truck") ? "; no trucks" : ""}.`,
    "No text, captions, logos or watermarks, and no close-ups of people.",
  ];
  return { prompt: lines.join("\n"), hour, queueM };
}
