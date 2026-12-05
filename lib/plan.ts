import { z } from "zod";

/**
 * A site's plan: the road, where traffic can be sent instead, how much
 * traffic there is, and the construction phases to compare. One document per
 * site, shared by the editor, the API, the database and the simulation.
 */

/** A→B and B→A, named in the road form by `fromName` and `toName`. */
export const DIRECTIONS = ["ab", "ba"] as const;
export const DirectionSchema = z.enum(DIRECTIONS);
export type Direction = z.infer<typeof DirectionSchema>;

export const VEHICLE_CLASSES = ["twoWheeler", "car", "bus", "truck"] as const;
export const VehicleClassSchema = z.enum(VEHICLE_CLASSES);
export type VehicleClass = z.infer<typeof VehicleClassSchema>;

const perDirection = <T extends z.ZodType>(value: T) =>
  z.object({ ab: value, ba: value });

/** [lat, lng] in degrees. */
const LatLngSchema = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
const PathSchema = z.array(LatLngSchema).max(400);

/** A detour found on the map, offered on the routes step until it is added. */
export const MapDetourSchema = z.object({
  name: z.string(),
  lengthKm: z.number().positive().max(50),
  speedKph: z.number().positive().max(120),
  path: PathSchema,
});
export type MapDetour = z.infer<typeof MapDetourSchema>;

/**
 * Where the site is, when it was picked on the map: the work zone from A to
 * B, the road leading into it each way (where a queue grows, starting at the
 * zone), and the detours found around it. Optional: a plan typed by hand has none.
 */
export const RoadMapSchema = z.object({
  a: LatLngSchema,
  b: LatLngSchema,
  path: PathSchema,
  upstream: z.object({ ab: PathSchema, ba: PathSchema }),
  detours: z.array(MapDetourSchema).max(4),
});
export type RoadMap = z.infer<typeof RoadMapSchema>;

export const RoadSchema = z.object({
  name: z.string(),
  fromName: z.string(),
  toName: z.string(),
  lanes: perDirection(z.number().int().min(1).max(5)),
  /** Length of the work zone stretch. */
  lengthKm: z.number().positive().max(20),
  /** Free-flow speed through it. */
  speedKph: z.number().positive().max(120),
  map: RoadMapSchema.optional(),
});
export type Road = z.infer<typeof RoadSchema>;

export const AltRouteSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** End to end, as a diverted vehicle drives it. */
  lengthKm: z.number().positive().max(50),
  /** Per direction. */
  lanes: z.number().int().min(1).max(5),
  speedKph: z.number().positive().max(120),
  /** Its own traffic at the peak hour, per direction. */
  backgroundPeakVph: z.number().min(0).max(20000),
  /** Its line on the map, when it was added from there. */
  path: PathSchema.optional(),
});
export type AltRoute = z.infer<typeof AltRouteSchema>;

export const DemandSchema = z.object({
  /** Vehicles per hour at the peak hour. */
  peakVph: perDirection(z.number().min(0).max(20000)),
  /** Shares of each vehicle class, summing to 1. */
  mix: z
    .object({
      twoWheeler: z.number().min(0).max(1),
      car: z.number().min(0).max(1),
      bus: z.number().min(0).max(1),
      truck: z.number().min(0).max(1),
    })
    .refine(
      (mix) => Math.abs(Object.values(mix).reduce((a, b) => a + b, 0) - 1) <= 0.01,
      "Vehicle mix must add up to 100%",
    ),
});
export type Demand = z.infer<typeof DemandSchema>;

/**
 * Whole hours, 0–24. `start > end` wraps past midnight (22–6 is night work);
 * `{ start: 0, end: 24 }` is all day.
 */
export const WorkHoursSchema = z.object({
  start: z.number().int().min(0).max(23),
  end: z.number().int().min(0).max(24),
});
export type WorkHours = z.infer<typeof WorkHoursSchema>;

export const ALL_DAY: WorkHours = { start: 0, end: 24 };

export const DiversionSchema = z.object({
  id: z.string().min(1),
  classes: z.array(VehicleClassSchema).min(1),
  /** Share of the matching vehicles sent away, 0–1. */
  share: z.number().min(0).max(1),
  altRouteId: z.string().min(1),
  directions: z.array(DirectionSchema).min(1),
  hours: WorkHoursSchema,
});
export type Diversion = z.infer<typeof DiversionSchema>;

export const PhaseSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** How many lanes are closed in each direction during work hours. */
  closedLanes: perDirection(z.number().int().min(0).max(4)),
  hours: WorkHoursSchema,
  diversions: z.array(DiversionSchema),
});
export type Phase = z.infer<typeof PhaseSchema>;

export const PlanSchema = z
  .object({
    road: RoadSchema,
    altRoutes: z.array(AltRouteSchema).max(2),
    demand: DemandSchema,
    phases: z.array(PhaseSchema),
  })
  .superRefine((plan, ctx) => {
    const routeIds = new Set(plan.altRoutes.map((route) => route.id));
    plan.phases.forEach((phase, p) => {
      for (const direction of DIRECTIONS) {
        if (phase.closedLanes[direction] >= plan.road.lanes[direction]) {
          ctx.addIssue({
            code: "custom",
            path: ["phases", p, "closedLanes", direction],
            message: "At least one lane must stay open",
          });
        }
      }
      phase.diversions.forEach((rule, d) => {
        if (!routeIds.has(rule.altRouteId)) {
          ctx.addIssue({
            code: "custom",
            path: ["phases", p, "diversions", d, "altRouteId"],
            message: "Unknown alternate route",
          });
        }
      });
    });
  });
export type Plan = z.infer<typeof PlanSchema>;

/** True when `hours` covers hour `h` (0–23). */
export function coversHour(hours: WorkHours, h: number): boolean {
  if (hours.start === hours.end) return false;
  return hours.start < hours.end
    ? h >= hours.start && h < hours.end
    : h >= hours.start || h < hours.end;
}
