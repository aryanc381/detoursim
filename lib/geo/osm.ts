import "server-only";
import {
  type LatLng,
  distanceToPath,
  heading,
  metresBetween,
  offset,
  pathLength,
  thin,
} from "./geometry";

/**
 * The site from OpenStreetMap's free services, until a Google Maps key
 * arrives: Nominatim for search and place names, Overpass for the road's
 * name and lanes, OSRM for the road's line and its detours. All are public
 * community servers with light-use policies, so every call is cached and
 * Nominatim is held to one request a second.
 */

const UA = { "User-Agent": "traffic-sim-prototype/0.1" };
const NOMINATIM = "https://nominatim.openstreetmap.org";
const OSRM = "https://router.project-osrm.org";
/** Checked 5 Dec 2026: the first answered in under a second; the main server took 27 s. */
const OVERPASS = ["https://overpass.openstreetmap.fr", "https://overpass.kumi.systems", "https://overpass-api.de"];
/** OSRM's car speeds are empty-road speeds; city traffic seldom flows faster. */
const MAX_FREE_FLOW_KPH = 40;
/** How far before and after the work zone the map follows the road. */
const APPROACH_M = 1500;

const cache = new Map<string, Promise<unknown>>();
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  let hit = cache.get(key) as Promise<T> | undefined;
  if (!hit) {
    hit = load();
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

let nominatimFree = 0;
/** Nominatim allows one request a second. */
async function nominatim<T>(path: string): Promise<T> {
  const wait = nominatimFree - Date.now();
  nominatimFree = Math.max(Date.now(), nominatimFree) + 1100;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const response = await fetch(`${NOMINATIM}${path}`, { headers: UA, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Nominatim answered HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export interface Place {
  name: string;
  detail: string;
  at: LatLng;
}

export function searchPlaces(query: string): Promise<Place[]> {
  return cached(`search:${query.toLowerCase()}`, async () => {
    const rows = await nominatim<{ name: string; display_name: string; lat: string; lon: string }[]>(
      `/search?format=jsonv2&limit=6&countrycodes=in&q=${encodeURIComponent(query)}`,
    );
    return rows.map((row) => ({
      name: row.name || row.display_name.split(",")[0],
      detail: row.display_name.split(",").slice(1, 4).join(",").trim(),
      at: [Number(row.lat), Number(row.lon)] as LatLng,
    }));
  });
}

/** A short name for the area around a point: the suburb, else the neighbourhood. */
function areaName(at: LatLng): Promise<string> {
  return cached(`area:${at[0].toFixed(4)},${at[1].toFixed(4)}`, async () => {
    const row = await nominatim<{ address?: Record<string, string> }>(
      `/reverse?format=jsonv2&zoom=16&lat=${at[0]}&lon=${at[1]}`,
    );
    const a = row.address ?? {};
    return a.suburb || a.neighbourhood || a.quarter || a.city_district || a.road || "";
  });
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs: { steps: { name: string; distance: number }[] }[];
}

function osrm(points: LatLng[], alternatives = false): Promise<OsrmRoute[]> {
  const coords = points.map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
  return cached(`osrm:${coords}:${alternatives}`, async () => {
    const response = await fetch(
      `${OSRM}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true${alternatives ? "&alternatives=3" : ""}`,
      { headers: UA, signal: AbortSignal.timeout(15_000) },
    );
    const body = (await response.json().catch(() => null)) as { code?: string; routes?: OsrmRoute[] } | null;
    if (!response.ok || body?.code !== "Ok" || !body.routes) {
      throw new Error(`OSRM could not route (${body?.code ?? response.status})`);
    }
    return body.routes;
  });
}

const lineOf = (route: OsrmRoute): LatLng[] => route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);

interface Way {
  tags: Record<string, string>;
  geometry: { lat: number; lon: number }[];
}

/** Main roads within `radius` metres of a point, with their tags and lines. */
function waysNear(at: LatLng, radius = 45): Promise<Way[]> {
  const query = `[out:json][timeout:20];way(around:${radius},${at[0]},${at[1]})[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"];out tags geom;`;
  return cached(`ways:${at[0].toFixed(5)},${at[1].toFixed(5)}`, async () => {
    let lastError = "";
    for (const host of OVERPASS) {
      try {
        const response = await fetch(`${host}/api/interpreter?data=${encodeURIComponent(query)}`, {
          headers: UA,
          signal: AbortSignal.timeout(host.includes("overpass-api.de") ? 30_000 : 10_000),
        });
        if (!response.ok) {
          lastError = `HTTP ${response.status}`;
          continue;
        }
        // A busy server answers 200 with an HTML error page: try the next.
        const text = await response.text();
        if (!text.trimStart().startsWith("{")) {
          lastError = "an error page";
          continue;
        }
        return (JSON.parse(text) as { elements: Way[] }).elements;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
    throw new Error(`Overpass did not answer (${lastError})`);
  });
}

const count = (value?: string) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/**
 * The road between a and b: its name, and lanes each way where OpenStreetMap
 * records them. A divided road is mapped as two one-way ways, and a road is
 * cut into many ways along its length, so each direction takes the widest
 * way of the same name running that way.
 */
async function roadBetween(a: LatLng, b: LatLng, zone: LatLng[], routeName: string) {
  const middle = zone[Math.floor(zone.length / 2)] ?? a;
  const ways = await waysNear(middle);
  const line = (way: Way): LatLng[] => way.geometry.map((p) => [p.lat, p.lon]);
  const nearest = ways
    .map((way) => ({ way, distance: distanceToPath(middle, line(way)) }))
    .sort((x, y) => x.distance - y.distance)[0]?.way;
  if (!nearest) return { name: routeName, lanes: undefined, oneWay: false };

  // The street the route drives along most, else the way nearest the middle.
  const named = (way: Way) => way.tags.name ?? way.tags.ref ?? "";
  const name = routeName && ways.some((way) => named(way) === routeName) ? routeName : named(nearest) || routeName;
  const along = heading(a, b);
  const lanes = { ab: 0, ba: 0 };
  let known = true;
  let oneWay = true;
  for (const way of ways.filter((w) => (w.tags.name ?? w.tags.ref ?? "") === name && name)) {
    const points = line(way);
    // Which way this way's line runs, against a→b, near the middle of the zone.
    let i = 1;
    let best = Infinity;
    for (let j = 1; j < points.length; j++) {
      const d = metresBetween(middle, points[j]);
      if (d < best) [best, i] = [d, j];
    }
    const [ex, ey] = heading(points[i - 1], points[i]);
    const forward = ex * along[0] + ey * along[1] >= 0 ? "ab" : "ba";
    const backward = forward === "ab" ? "ba" : "ab";
    const total = count(way.tags.lanes);
    const tag = way.tags.oneway;
    if (tag === "yes" || tag === "1" || tag === "true" || tag === "-1") {
      if (!total) known = false;
      const side = tag === "-1" ? backward : forward;
      lanes[side] = Math.max(lanes[side], total ?? 0);
    } else {
      oneWay = false;
      const f = count(way.tags["lanes:forward"]) ?? (total ? Math.ceil(total / 2) : undefined);
      const r = count(way.tags["lanes:backward"]) ?? (total ? Math.floor(total / 2) : undefined);
      if (!f || !r) known = false;
      lanes[forward] = Math.max(lanes[forward], f ?? 0);
      lanes[backward] = Math.max(lanes[backward], r ?? 0);
    }
  }
  const clamp = (n: number) => Math.max(1, Math.min(5, n));
  return {
    name,
    lanes: known && lanes.ab > 0 ? { ab: clamp(lanes.ab), ba: clamp(Math.max(lanes.ba, 1)) } : undefined,
    // Every way one-way in the same direction: no traffic comes back.
    oneWay: oneWay && lanes.ba === 0 && lanes.ab > 0,
  };
}

/** How much of `zone` a route drives along. */
const shareOn = (zone: LatLng[], route: LatLng[]) =>
  zone.filter((point) => distanceToPath(point, route) < 30).length / Math.max(zone.length, 1);

/** The street a route drives along for most of its length. */
function mainStreet(route: OsrmRoute): string {
  const byName = new Map<string, number>();
  for (const step of route.legs.flatMap((leg) => leg.steps)) {
    if (step.name) byName.set(step.name, (byName.get(step.name) ?? 0) + step.distance);
  }
  return [...byName.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
}

/** The street a detour mostly runs on, other than the work zone's own. */
function viaName(route: OsrmRoute, roadName: string): string {
  const byName = new Map<string, number>();
  for (const step of route.legs.flatMap((leg) => leg.steps)) {
    if (!step.name || step.name === roadName) continue;
    byName.set(step.name, (byName.get(step.name) ?? 0) + step.distance);
  }
  const top = [...byName.entries()].sort((x, y) => y[1] - x[1])[0];
  return top ? `Via ${top[0]}` : "Detour";
}

export interface Detour {
  name: string;
  /** As the simulation counts it: the detour in place of the work zone. */
  lengthKm: number;
  speedKph: number;
  path: LatLng[];
}

export interface SiteFromMap {
  road: {
    name: string;
    fromName: string;
    toName: string;
    lengthKm: number;
    speedKph: number;
    lanes?: { ab: number; ba: number };
    oneWay: boolean;
  };
  map: {
    a: LatLng;
    b: LatLng;
    path: LatLng[];
    upstream: { ab: LatLng[]; ba: LatLng[] };
    detours: Detour[];
  };
  notes: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const speedOf = (route: OsrmRoute) =>
  Math.min(MAX_FREE_FLOW_KPH, Math.max(10, Math.round((route.distance / Math.max(route.duration, 1)) * 3.6)));

/** Everything the road and routes steps need, from the two ends of the work zone. */
export async function siteFromMap(a: LatLng, b: LatLng): Promise<SiteFromMap> {
  const notes: string[] = [];
  const [zoneRoute] = await osrm([a, b]);
  const zone = lineOf(zoneRoute);
  // Snap the ends to where OSRM put the road.
  const [start, end] = [zone[0], zone[zone.length - 1]];

  // Points a little before and after the zone, straight out from its ends.
  const [hx, hy] = heading(start, end);
  const before = offset(start, -hx * APPROACH_M, -hy * APPROACH_M);
  const after = offset(end, hx * APPROACH_M, hy * APPROACH_M);

  const [road, fromName, toName, approachAb, approachBa, through, ...vias] = await Promise.all([
    roadBetween(start, end, zone, mainStreet(zoneRoute)).catch((error: Error) => {
      notes.push(`Road name and lanes not read: ${error.message}.`);
      return { name: mainStreet(zoneRoute), lanes: undefined, oneWay: false };
    }),
    areaName(before).catch(() => ""),
    areaName(after).catch(() => ""),
    // The road leading into the zone each way: where a queue grows.
    osrm([before, start]).then((r) => lineOf(r[0]).reverse()),
    osrm([after, end]).then((r) => lineOf(r[0]).reverse()),
    osrm([before, after], true),
    // Forced detours, round either side of the zone's middle.
    ...[1, -1].map((side) => {
      const middle = zone[Math.floor(zone.length / 2)];
      const via = offset(middle, -hy * side * 900, hx * side * 900);
      return osrm([before, via, after]).catch(() => [] as OsrmRoute[]);
    }),
  ]);

  // What a vehicle drives anyway, before and after the zone.
  const shared = Math.max(0, pathLength(approachAb) + metresBetween(end, after) * 0.98);
  const detours: Detour[] = [];
  for (const route of [...through, ...vias.flat()]) {
    const line = lineOf(route);
    if (shareOn(zone, line) > 0.4) continue;
    const lengthKm = round1(Math.max(zoneRoute.distance * 1.05, route.distance - shared) / 1000);
    if (detours.some((d) => Math.abs(d.lengthKm - lengthKm) / lengthKm < 0.06)) continue;
    detours.push({ name: viaName(route, road.name), lengthKm, speedKph: speedOf(route), path: thin(line, 160) });
  }
  detours.sort((x, y) => x.lengthKm - y.lengthKm);
  if (detours.length === 0) notes.push("No detour found around the zone; add alternate routes by hand.");
  if (!road.lanes) notes.push("OpenStreetMap has no lane count here; set the lanes by hand or read them from a photo.");

  return {
    road: {
      name: road.name,
      fromName,
      toName,
      lengthKm: round1(Math.max(0.1, zoneRoute.distance / 1000)),
      speedKph: speedOf(zoneRoute),
      lanes: road.lanes,
      oneWay: road.oneWay,
    },
    map: {
      a: start,
      b: end,
      path: thin(zone, 120),
      upstream: { ab: thin(approachAb, 120), ba: thin(approachBa, 120) },
      detours: detours.slice(0, 3),
    },
    notes,
  };
}
