import { fail } from "@/lib/api";
import { startGenieSession } from "@/lib/gemini/walk";

/**
 * Starts a Genie session for the browser: answers { interactionId, token }.
 * The app has no sign-in, so a link that leaks could spend money: this caps
 * new sessions per hour on each server instance (GENIE_SESSIONS_PER_HOUR,
 * default 20; at most 120 s and about $12 each).
 */
const LIMIT = Number(process.env.GENIE_SESSIONS_PER_HOUR) || 20;
const started: number[] = [];

export async function POST() {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  while (started.length && started[0] < hourAgo) started.shift();
  if (started.length >= LIMIT) {
    return fail(429, `Walks are limited to ${LIMIT} an hour. Try again later.`);
  }
  try {
    const session = await startGenieSession();
    started.push(Date.now());
    return Response.json(session);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("genie session failed", message);
    return fail(502, `Genie could not start: ${message}`);
  }
}
