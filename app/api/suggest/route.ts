import { fail, parsePlan } from "@/lib/api";
import { suggestChanges } from "@/lib/gemini/suggest";
import { isLanguage } from "@/lib/i18n/languages";
import { digest } from "@/lib/suggest";
import { compare } from "@/lib/sim/simulate";

/** POST { plan }: Gemini's suggested changes. The browser measures each. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { plan?: unknown; language?: unknown } | null;
  const parsed = parsePlan(body?.plan);
  if (!parsed.plan) return fail(400, "Invalid plan", parsed.issues);
  try {
    const suggestions = await suggestChanges(
      digest(parsed.plan, compare(parsed.plan)),
      isLanguage(body?.language) ? body.language : "en",
    );
    return Response.json({ suggestions });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("suggest failed", message);
    return fail(502, `Gemini could not suggest changes: ${message}`);
  }
}
