import { and, eq } from "drizzle-orm";
import { fail, isUuid } from "@/lib/api";
import { db } from "@/lib/db/client";
import { renders } from "@/lib/db/schema";

/** A finished clip's bytes. A clip never changes, so browsers may keep it. */
export async function GET(_request: Request, ctx: RouteContext<"/api/renders/[id]">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such clip");
  const [row] = await db
    .select({ video: renders.video })
    .from(renders)
    .where(and(eq(renders.id, id), eq(renders.status, "ready")));
  if (!row?.video) return fail(404, "No such clip");
  return new Response(new Uint8Array(row.video), {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(row.video.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
