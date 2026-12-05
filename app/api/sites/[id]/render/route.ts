import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { fail, isUuid } from "@/lib/api";
import { db } from "@/lib/db/client";
import { renders, sites } from "@/lib/db/schema";
import { renderClip } from "@/lib/gemini/render";
import { ensureSampleSite } from "@/lib/sample-site";

/** A render still "rendering" after this long is taken to have died. */
const STALE_MS = 6 * 60 * 1000;

/**
 * Renders one phase of a saved site as a clip: JSON { phaseId, prompt,
 * lookupOnly? }. The browser builds the prompt from its simulation. The same
 * prompt is never rendered twice: a ready clip for its hash is returned as
 * is. With lookupOnly, nothing is rendered; the answer says whether a clip
 * exists. Otherwise the call waits for Omni (about 20–90 s).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/sites/[id]/render">) {
  const { id: key } = await ctx.params;
  // "sample": the unsaved sample, whose clips live on a hidden site of its own.
  const id = key === "sample" ? await ensureSampleSite() : key;
  if (!isUuid(id)) return fail(404, "No such site");
  const body = (await request.json().catch(() => null)) as {
    phaseId?: unknown;
    prompt?: unknown;
    lookupOnly?: unknown;
  } | null;
  const phaseId = typeof body?.phaseId === "string" ? body.phaseId : "";
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!phaseId || !prompt || prompt.length > 4000) return fail(400, "Expected { phaseId, prompt }");
  const promptHash = createHash("sha256").update(prompt).digest("hex");

  const [latest] = await db
    .select({ id: renders.id, status: renders.status, error: renders.error, createdAt: renders.createdAt })
    .from(renders)
    .where(and(eq(renders.siteId, id), eq(renders.promptHash, promptHash)))
    .orderBy(desc(renders.createdAt))
    .limit(1);
  const inFlight =
    latest?.status === "rendering" && Date.now() - latest.createdAt.getTime() < STALE_MS;
  if (latest?.status === "ready" || inFlight || body?.lookupOnly) {
    return Response.json({
      renderId: latest?.id ?? null,
      status: inFlight ? "rendering" : (latest?.status ?? "none"),
      error: latest?.error ?? undefined,
    });
  }

  const [site] = await db
    .select({ photo: sites.photo, mime: sites.photoMime })
    .from(sites)
    .where(eq(sites.id, id));
  if (!site) return fail(404, "No such site");
  if (!site.photo || !site.mime) return fail(400, "Save a photo with the site before rendering");

  const [row] = await db
    .insert(renders)
    .values({ siteId: id, phaseId, promptHash, prompt })
    .returning({ id: renders.id });
  try {
    const video = await renderClip(site.photo, site.mime, prompt);
    await db.update(renders).set({ status: "ready", video }).where(eq(renders.id, row.id));
    return Response.json({ renderId: row.id, status: "ready" });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("render failed", message);
    await db
      .update(renders)
      .set({ status: "failed", error: message.slice(0, 500) })
      .where(eq(renders.id, row.id));
    return fail(502, `The video could not be generated: ${message}`);
  }
}
