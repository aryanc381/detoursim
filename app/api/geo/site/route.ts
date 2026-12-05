import { fail } from "@/lib/api";
import type { LatLng } from "@/lib/geo/geometry";
import { metresBetween } from "@/lib/geo/geometry";
import { siteFromMap } from "@/lib/geo/osm";

const isLatLng = (value: unknown): value is LatLng =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((n) => typeof n === "number" && Number.isFinite(n)) &&
  Math.abs(value[0]) <= 90 &&
  Math.abs(value[1]) <= 180;

/** POST { a, b }: the road between two points, its approaches and detours. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { a?: unknown; b?: unknown } | null;
  if (!isLatLng(body?.a) || !isLatLng(body?.b)) return fail(400, "Expected { a: [lat, lng], b: [lat, lng] }");
  const metres = metresBetween(body.a, body.b);
  if (metres < 50 || metres > 10_000) return fail(400, "Pick two points between 50 m and 10 km apart");
  try {
    return Response.json(await siteFromMap(body.a, body.b));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("site from map failed", message);
    return fail(502, `The map services did not answer: ${message}`);
  }
}
