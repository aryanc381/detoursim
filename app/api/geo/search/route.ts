import { fail } from "@/lib/api";
import { searchPlaces } from "@/lib/geo/osm";

/** GET ?q=: places in India from OpenStreetMap, for the map's search box. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 3 || query.length > 120) return fail(400, "Search for at least 3 letters");
  try {
    return Response.json({ places: await searchPlaces(query) });
  } catch (cause) {
    return fail(502, `Search failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
