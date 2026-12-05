import { fail } from "@/lib/api";
import { writeNotice } from "@/lib/gemini/notice";

/** POST { facts }: the notice's public text in Marathi and English. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { facts?: unknown } | null;
  const facts = body?.facts;
  if (!facts || typeof facts !== "object" || JSON.stringify(facts).length > 8000) {
    return fail(400, "Expected { facts }");
  }
  try {
    return Response.json({ text: await writeNotice(facts) });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("notice failed", message);
    return fail(502, `Gemini could not write the notice: ${message}`);
  }
}
