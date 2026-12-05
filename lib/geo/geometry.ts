/**
 * Small geometry on [lat, lng] pairs, enough for one road and its detours
 * within a city: an equirectangular projection around the points is exact to
 * well under a metre over a few kilometres.
 */

export type LatLng = [number, number];

const R = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Metres east and north of `origin`. */
function local(origin: LatLng, point: LatLng): [number, number] {
  const x = rad(point[1] - origin[1]) * Math.cos(rad(origin[0])) * R;
  const y = rad(point[0] - origin[0]) * R;
  return [x, y];
}

export function metresBetween(a: LatLng, b: LatLng): number {
  const [x, y] = local(a, b);
  return Math.hypot(x, y);
}

export function pathLength(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += metresBetween(path[i - 1], path[i]);
  return total;
}

/** The point `metres` from `from`, in the direction from `toward` to `from` when negative. */
export function offset(from: LatLng, east: number, north: number): LatLng {
  return [from[0] + (north / R) * (180 / Math.PI), from[1] + (east / (R * Math.cos(rad(from[0])))) * (180 / Math.PI)];
}

/** Unit vector (east, north) from a to b. */
export function heading(a: LatLng, b: LatLng): [number, number] {
  const [x, y] = local(a, b);
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
}

/** Shortest distance from a point to a polyline, in metres. */
export function distanceToPath(point: LatLng, path: LatLng[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = local(point, path[i - 1]);
    const [bx, by] = local(point, path[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  if (path.length === 1) best = metresBetween(point, path[0]);
  return best;
}

/** The first `metres` of a path, cut mid-segment where it ends. */
export function slicePath(path: LatLng[], metres: number): LatLng[] {
  if (path.length === 0 || metres <= 0) return [];
  const out: LatLng[] = [path[0]];
  let left = metres;
  for (let i = 1; i < path.length; i++) {
    const step = metresBetween(path[i - 1], path[i]);
    if (step >= left) {
      const t = left / (step || 1);
      out.push([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t]);
      return out;
    }
    out.push(path[i]);
    left -= step;
  }
  return out;
}

/** At most `max` points, evenly picked, keeping both ends; 6 decimals (about 10 cm). */
export function thin(path: LatLng[], max = 150): LatLng[] {
  const round = (p: LatLng): LatLng => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];
  if (path.length <= max) return path.map(round);
  const out: LatLng[] = [];
  for (let i = 0; i < max; i++) out.push(round(path[Math.round((i * (path.length - 1)) / (max - 1))]));
  return out;
}
