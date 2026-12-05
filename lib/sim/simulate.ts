import {
  type Direction,
  DIRECTIONS,
  type Phase,
  type Plan,
  VEHICLE_CLASSES,
  coversHour,
} from "../plan";
import {
  METRES_PER_QUEUED_PCU,
  OCCUPANCY,
  PCU,
  SATURATION_FLOW_PCU_PER_LANE,
  WEEKDAY_CURVE,
  WORK_ZONE_FACTOR,
  bprMinutes,
} from "./demand";
import { createStreams, poisson } from "./random";

/**
 * A seeded, second-by-second queue model of one weekday at the work zone.
 *
 * Every run on one seed meets exactly the same arrivals: they come from their
 * own random streams, and the coin flips for diversions from others. So a
 * phase, the same phase with diversions, and the no-construction baseline
 * differ only by the plan, and each vehicle can be paired with itself across
 * runs to measure the delay the plan adds.
 */

export const DEFAULT_SEED = 20261205;

const SECONDS_PER_DAY = 86_400;
const MINUTES_PER_DAY = 1_440;
/** Queues left at midnight drain for at most this long; no new arrivals. */
const MAX_DRAIN_SECONDS = SECONDS_PER_DAY;

export interface RunResult {
  /** Vehicles that reached the work zone in the day, both directions. */
  vehicles: number;
  /** Extra delay per vehicle against the baseline, diverted ones included. */
  avgExtraDelayMin: number;
  worstQueueM: number;
  /** "08:47" */
  worstQueueAt: string;
  worstQueueDirection: Direction;
  /** People-hours lost per day against the baseline, alternate-route spillover included. */
  extraCommuterHours: number;
  diverted: number;
  /** How much slower each alternate route got at its worst hour, in minutes. */
  altRoutes: { id: string; peakExtraMin: number }[];
  /** Queue length in metres at the end of each minute of the day. */
  queueByMinute: Record<Direction, Float32Array>;
  /** Hour of the worst queue, or of the start of work when nothing queues. */
  peakHour: number;
}

export interface PhaseComparison {
  phaseId: string;
  withoutDiversions: RunResult;
  /** Null when the phase has no diversion rules. */
  withDiversions: RunResult | null;
}

export interface Comparison {
  baseline: RunResult;
  phases: PhaseComparison[];
}

/** Runs the baseline and every phase, with and without its diversions, on one seed. */
export function compare(plan: Plan, seed = DEFAULT_SEED): Comparison {
  const baseline = simulateDay(plan, null, false, seed);
  return {
    baseline: summarize(plan, null, baseline, baseline),
    phases: plan.phases.map((phase) => ({
      phaseId: phase.id,
      withoutDiversions: summarize(
        plan,
        phase,
        simulateDay(plan, phase, false, seed),
        baseline,
      ),
      withDiversions:
        phase.diversions.length > 0
          ? summarize(plan, phase, simulateDay(plan, phase, true, seed), baseline)
          : null,
    })),
  };
}

/** The vehicles of one direction, in arrival order, identical across runs. */
interface DirectionLog {
  classIndex: number[];
  /** Seconds lost: the queue wait, or for a diverted vehicle the detour's extra time. */
  wait: number[];
}

interface DayRun {
  logs: Record<Direction, DirectionLog>;
  diverted: number;
  /** Person-seconds the alternate routes' own traffic lost to diverted vehicles. */
  spilloverPersonSeconds: number;
  altPeakExtraMin: number[];
  worstQueueM: number;
  worstQueueSecond: number;
  worstQueueDirection: Direction;
  queueByMinute: Record<Direction, Float32Array>;
}

/** A diverted vehicle, priced once the alternate routes' hourly loads are known. */
interface Detour {
  direction: Direction;
  index: number;
  route: number;
  hour: number;
}

function simulateDay(
  plan: Plan,
  phase: Phase | null,
  withDiversions: boolean,
  seed: number,
): DayRun {
  const streams = createStreams(seed);
  const routeIndex = new Map(plan.altRoutes.map((route, i) => [route.id, i]));
  const detours: Detour[] = [];
  // Diverted PCU per route, direction and hour.
  const divertedPcu = plan.altRoutes.map(() => ({
    ab: new Float64Array(24),
    ba: new Float64Array(24),
  }));

  const run: DayRun = {
    logs: { ab: { classIndex: [], wait: [] }, ba: { classIndex: [], wait: [] } },
    diverted: 0,
    spilloverPersonSeconds: 0,
    altPeakExtraMin: plan.altRoutes.map(() => 0),
    worstQueueM: 0,
    worstQueueSecond: 0,
    worstQueueDirection: "ab",
    queueByMinute: {
      ab: new Float32Array(MINUTES_PER_DAY),
      ba: new Float32Array(MINUTES_PER_DAY),
    },
  };

  for (const direction of DIRECTIONS) {
    const log = run.logs[direction];
    const lanes = plan.road.lanes[direction];
    const arrive = VEHICLE_CLASSES.map((c) => streams(`arrive:${direction}:${c}`));
    const divert = VEHICLE_CLASSES.map((c) => streams(`divert:${direction}:${c}`));
    const pcu = VEHICLE_CLASSES.map((c) => PCU[c]);
    const perSecond = VEHICLE_CLASSES.map(
      (c) => (plan.demand.peakVph[direction] * plan.demand.mix[c]) / 3600,
    );

    // FIFO of vehicle indices; `head` moves instead of shifting the array.
    const queue: number[] = [];
    const arrivedAt: number[] = [];
    let head = 0;
    let queuedPcu = 0;
    let credit = 0;

    for (
      let s = 0;
      s < SECONDS_PER_DAY || (head < queue.length && s < SECONDS_PER_DAY + MAX_DRAIN_SECONDS);
      s++
    ) {
      const hour = Math.floor(s / 3600) % 24;
      // The phase while its work hours are on, else null: all lanes open.
      const active = phase !== null && coversHour(phase.hours, hour) ? phase : null;

      if (s < SECONDS_PER_DAY) {
        for (let c = 0; c < VEHICLE_CLASSES.length; c++) {
          const count = poisson(arrive[c], perSecond[c] * WEEKDAY_CURVE[hour]);
          for (let k = 0; k < count; k++) {
            const index = log.classIndex.length;
            log.classIndex.push(c);
            log.wait.push(0);
            arrivedAt.push(s);

            const rule =
              withDiversions && active
                ? active.diversions.find(
                    (d) =>
                      d.classes.includes(VEHICLE_CLASSES[c]) &&
                      d.directions.includes(direction) &&
                      coversHour(d.hours, hour),
                  )
                : undefined;
            const route = rule ? routeIndex.get(rule.altRouteId) : undefined;
            if (rule && route !== undefined && divert[c].next() < rule.share) {
              detours.push({ direction, index, route, hour });
              divertedPcu[route][direction][hour] += pcu[c];
              run.diverted++;
              continue;
            }
            queue.push(index);
            queuedPcu += pcu[c];
          }
        }
      }

      const open = lanes - (active ? active.closedLanes[direction] : 0);
      const factor = open < lanes ? WORK_ZONE_FACTOR : 1;
      const capacityPerSecond = (open * SATURATION_FLOW_PCU_PER_LANE * factor) / 3600;
      credit += capacityPerSecond;
      while (head < queue.length) {
        const index = queue[head];
        const need = pcu[log.classIndex[index]];
        if (credit < need) break;
        credit -= need;
        queuedPcu -= need;
        log.wait[index] = s - arrivedAt[index];
        head++;
      }
      // Idle seconds do not bank capacity for later.
      if (head === queue.length) {
        credit = Math.min(credit, capacityPerSecond);
        queuedPcu = 0;
      }

      const queueM = (queuedPcu * METRES_PER_QUEUED_PCU) / lanes;
      if (queueM > run.worstQueueM) {
        run.worstQueueM = queueM;
        run.worstQueueSecond = s;
        run.worstQueueDirection = direction;
      }
      if (s < SECONDS_PER_DAY && s % 60 === 59) {
        run.queueByMinute[direction][(s - 59) / 60] = queueM;
      }
    }
  }

  priceDetours(plan, detours, divertedPcu, run);
  return run;
}

/**
 * Diverted vehicles never queue at the work zone: each one loses the
 * alternate route's travel time at that hour's load, less the work zone's
 * free-flow time. The routes' own traffic loses time to them too.
 */
function priceDetours(
  plan: Plan,
  detours: Detour[],
  divertedPcu: Record<Direction, Float64Array>[],
  run: DayRun,
) {
  const workZoneFreeMin = (plan.road.lengthKm / plan.road.speedKph) * 60;
  // Travel minutes per route, direction and hour, with the diverted load.
  const minutes = plan.altRoutes.map((route, r) => {
    const freeMin = (route.lengthKm / route.speedKph) * 60;
    const capacity = route.lanes * SATURATION_FLOW_PCU_PER_LANE;
    const byDirection = { ab: new Float64Array(24), ba: new Float64Array(24) };
    for (const direction of DIRECTIONS) {
      for (let h = 0; h < 24; h++) {
        const background = route.backgroundPeakVph * WEEKDAY_CURVE[h];
        const loaded = bprMinutes(freeMin, background + divertedPcu[r][direction][h], capacity);
        const unloaded = bprMinutes(freeMin, background, capacity);
        byDirection[direction][h] = loaded;
        const slower = loaded - unloaded;
        run.altPeakExtraMin[r] = Math.max(run.altPeakExtraMin[r], slower);
        // Background traffic counted as cars, at car occupancy.
        run.spilloverPersonSeconds += background * slower * 60 * OCCUPANCY.car;
      }
    }
    return byDirection;
  });

  for (const { direction, index, route, hour } of detours) {
    run.logs[direction].wait[index] = Math.max(
      0,
      (minutes[route][direction][hour] - workZoneFreeMin) * 60,
    );
  }
}

/** One run measured against the baseline, vehicle by vehicle. */
function summarize(plan: Plan, phase: Phase | null, day: DayRun, baseline: DayRun): RunResult {
  let vehicles = 0;
  let extraSeconds = 0;
  let extraPersonSeconds = day.spilloverPersonSeconds;
  for (const direction of DIRECTIONS) {
    const log = day.logs[direction];
    const base = baseline.logs[direction];
    vehicles += log.wait.length;
    for (let i = 0; i < log.wait.length; i++) {
      const extra = log.wait[i] - base.wait[i];
      extraSeconds += extra;
      extraPersonSeconds += extra * OCCUPANCY[VEHICLE_CLASSES[log.classIndex[i]]];
    }
  }

  const queued = day.worstQueueM >= 1;
  const worstHour = Math.floor(day.worstQueueSecond / 3600) % 24;
  const worstMinute = Math.floor(day.worstQueueSecond / 60) % 60;
  return {
    vehicles,
    avgExtraDelayMin: vehicles ? extraSeconds / vehicles / 60 : 0,
    worstQueueM: day.worstQueueM,
    worstQueueAt: queued
      ? `${String(worstHour).padStart(2, "0")}:${String(worstMinute).padStart(2, "0")}`
      : "—",
    worstQueueDirection: day.worstQueueDirection,
    extraCommuterHours: extraPersonSeconds / 3600,
    diverted: day.diverted,
    altRoutes: plan.altRoutes.map((route, r) => ({
      id: route.id,
      peakExtraMin: day.altPeakExtraMin[r],
    })),
    queueByMinute: day.queueByMinute,
    peakHour: queued ? worstHour : (phase?.hours.start ?? 9),
  };
}
