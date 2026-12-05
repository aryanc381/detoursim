import type { Plan, RoadMap } from "./plan";
// The work zone on the map: the last 1.2 km of Ganeshkhind Road before
// University Chowk, read from OpenStreetMap through /api/geo/site.
import SAMPLE_MAP from "./sample-map.json";

/**
 * University Chowk, Ganeshkhind Road, during the flyover and metro work.
 * Bundled so the demo runs offline and without the database. Volumes and
 * lengths are plausible placeholders, not traffic counts.
 */
export const SAMPLE_NAME = "University Chowk (sample)";

export const SAMPLE_PLAN: Plan = {
  road: {
    name: "Ganeshkhind Road at University Chowk",
    fromName: "Shivajinagar",
    toName: "Aundh / Baner",
    lanes: { ab: 3, ba: 3 },
    lengthKm: 1.2,
    speedKph: 30,
    map: SAMPLE_MAP as RoadMap,
  },
  altRoutes: [
    {
      id: "pashan",
      name: "Pashan Road",
      lengthKm: 3.4,
      lanes: 2,
      speedKph: 25,
      backgroundPeakVph: 1400,
    },
    {
      id: "senapati",
      name: "Senapati Bapat Road",
      lengthKm: 4.1,
      lanes: 2,
      speedKph: 25,
      backgroundPeakVph: 1800,
    },
  ],
  demand: {
    peakVph: { ab: 3300, ba: 3000 },
    mix: { twoWheeler: 0.62, car: 0.28, bus: 0.04, truck: 0.06 },
  },
  phases: [
    {
      id: "p1-day",
      name: "Phase 1: one lane closed, daytime",
      closedLanes: { ab: 1, ba: 0 },
      hours: { start: 8, end: 20 },
      diversions: [],
    },
    {
      id: "p1-night",
      name: "Phase 1: one lane closed, night",
      closedLanes: { ab: 1, ba: 0 },
      hours: { start: 22, end: 6 },
      diversions: [],
    },
    {
      id: "p1-day-trucks",
      name: "Phase 1: daytime + truck ban",
      closedLanes: { ab: 1, ba: 0 },
      hours: { start: 8, end: 20 },
      diversions: [
        {
          id: "d1",
          classes: ["truck"],
          share: 1,
          altRouteId: "pashan",
          directions: ["ab"],
          hours: { start: 8, end: 20 },
        },
      ],
    },
  ],
};

/** A new site before anything is known about it: one phase to start from. */
export function blankPlan(): Plan {
  return {
    road: { name: "", fromName: "A", toName: "B", lanes: { ab: 2, ba: 2 }, lengthKm: 1, speedKph: 30 },
    altRoutes: [],
    demand: {
      peakVph: { ab: 2000, ba: 2000 },
      mix: { twoWheeler: 0.62, car: 0.28, bus: 0.04, truck: 0.06 },
    },
    phases: [
      { id: "phase-1", name: "Phase 1", closedLanes: { ab: 1, ba: 0 }, hours: { start: 8, end: 20 }, diversions: [] },
    ],
  };
}

/** The sample's photo: a CC BY 4.0 image from Wikimedia Commons, shown with its credit. */
export const SAMPLE_PHOTO = {
  url: "/sample/ganeshkhind-metro-flyover.jpg",
  credit: "“WIP of double decker Pune Metro Line 3 and Ganeshkhind Road flyover” by DesiBoy101, CC BY 4.0, via Wikimedia Commons",
  href: "https://commons.wikimedia.org/wiki/File:WIP_of_double_decker_Pune_Metro_Line_3_and_Ganeshkhind_Road_flyover.jpg",
};

/**
 * The sample's videos are kept against this site, created the first time one
 * is asked for and never listed, so the sample can show and make clips
 * without being saved.
 */
export const SAMPLE_SITE_ID = "00000000-0000-4000-8000-00000000a001";
