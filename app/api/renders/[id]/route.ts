import { and, eq } from "drizzle-orm";
import { fail, isUuid } from "@/lib/api";
import { db } from "@/lib/db/client";
import { renders } from "@/lib/db/schema";

/**
 * A finished clip's bytes. A clip never changes, so browsers may keep it.
 * Answers byte ranges too: Safari plays no video from a server that does not.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/renders/[id]">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such clip");
  const [row] = await db
    .select({ video: renders.video })
    .from(renders)
    .where(and(eq(renders.id, id), eq(renders.status, "ready")));
  if (!row?.video) return fail(404, "No such clip");
  const bytes = new Uint8Array(row.video);
  const size = bytes.length;
  const headers = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    // "bytes=a-b", "bytes=a-" or the last n bytes, "bytes=-n".
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new Response(bytes.subarray(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
    });
  }
  return new Response(bytes, { headers: { ...headers, "Content-Length": String(size) } });
}
