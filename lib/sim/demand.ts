import type { VehicleClass } from "../plan";

/**
 * Share of the peak hour's traffic in each hour of a weekday, 0–23: two
 * peaks, 9–10 and 18–19. An assumption for a typical Indian urban arterial,
 * not a count; the UI says so.
 */
export const WEEKDAY_CURVE = [
  0.1, 0.06, 0.05, 0.05, 0.08, 0.18, 0.4, 0.7, 0.95, 1.0, 0.85, 0.7, 0.65,
  0.65, 0.68, 0.72, 0.82, 0.95, 1.0, 0.92, 0.7, 0.45, 0.28, 0.16,
] as const;

/** Passenger-car units per vehicle, IRC:106-1990 (urban roads). */
export const PCU: Record<VehicleClass, number> = {
  twoWheeler: 0.5,
  car: 1.0,
  bus: 2.2,
  truck: 2.2,
};

/** People per vehicle, for commuter-hours. An assumption. */
export const OCCUPANCY: Record<VehicleClass, number> = {
  twoWheeler: 1.2,
  car: 1.8,
  bus: 40,
  truck: 1.2,
};

/** PCU per hour one open lane passes, urban midblock, mixed traffic. */
export const SATURATION_FLOW_PCU_PER_LANE = 1500;

/** Flow left on the open lanes while any lane in that direction is closed. */
export const WORK_ZONE_FACTOR = 0.8;

/** Road length one queued PCU takes up. */
export const METRES_PER_QUEUED_PCU = 7;

/** Bureau of Public Roads travel time: free-flow time grown by load. */
export function bprMinutes(freeFlowMin: number, volume: number, capacity: number) {
  if (capacity <= 0) return Infinity;
  return freeFlowMin * (1 + 0.15 * (volume / capacity) ** 4);
}
