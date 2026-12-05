import { describe, expect, it } from "vitest";
import { ALL_DAY, type Phase, type Plan, PlanSchema } from "../plan";
import { compare } from "./simulate";

const ROAD_ONLY: Plan = {
  road: {
    name: "Test road",
    fromName: "A",
    toName: "B",
    lanes: { ab: 2, ba: 2 },
    lengthKm: 1,
    speedKph: 30,
  },
  altRoutes: [
    { id: "alt", name: "Side road", lengthKm: 3, lanes: 1, speedKph: 25, backgroundPeakVph: 600 },
  ],
  demand: {
    peakVph: { ab: 2400, ba: 2000 },
    mix: { twoWheeler: 0.6, car: 0.3, bus: 0.05, truck: 0.05 },
  },
  phases: [],
};

const closeOneLane: Phase = {
  id: "close",
  name: "One lane closed all day",
  closedLanes: { ab: 1, ba: 0 },
  hours: ALL_DAY,
  diversions: [],
};

const closeOneLaneAndDivert: Phase = {
  ...closeOneLane,
  id: "divert",
  diversions: [
    {
      id: "d",
      classes: ["truck", "car"],
      share: 1,
      altRouteId: "alt",
      directions: ["ab"],
      hours: ALL_DAY,
    },
  ],
};

const plan = (...phases: Phase[]) => PlanSchema.parse({ ...ROAD_ONLY, phases });

describe("compare", () => {
  it("gives the same results for the same plan and seed", () => {
    const first = compare(plan(closeOneLane, closeOneLaneAndDivert), 7);
    const second = compare(plan(closeOneLane, closeOneLaneAndDivert), 7);
    expect(second).toEqual(first);
  });

  it("never gets better when a lane closes", () => {
    const { baseline, phases } = compare(plan(closeOneLane));
    const closed = phases[0].withoutDiversions;
    expect(closed.avgExtraDelayMin).toBeGreaterThan(0);
    expect(closed.extraCommuterHours).toBeGreaterThan(0);
    expect(closed.worstQueueM).toBeGreaterThanOrEqual(baseline.worstQueueM);
  });

  it("relieves the work zone and loads the alternate route when traffic is diverted", () => {
    const { phases } = compare(plan(closeOneLaneAndDivert));
    const { withoutDiversions, withDiversions } = phases[0];
    expect(withDiversions).not.toBeNull();
    expect(withDiversions!.worstQueueM).toBeLessThan(withoutDiversions.worstQueueM);
    expect(withDiversions!.diverted).toBeGreaterThan(0);
    expect(withDiversions!.altRoutes[0].peakExtraMin).toBeGreaterThan(0);
    expect(withoutDiversions.diverted).toBe(0);
  });
});
