import "server-only";
import { z } from "zod";
import { LANGUAGES, type Language } from "@/lib/i18n/languages";
import { SuggestionSchema, type Suggestion } from "@/lib/suggest";
import { geminiClient, TEXT_MODEL } from "./client";

const AnswerSchema = z.object({ suggestions: z.array(SuggestionSchema).max(6) });

const PROMPT = (digestJson: string, language: string) => `
You are a traffic engineer planning road work in Pune, India, to IRC:SP:55.
Below is a work-zone plan and how a seeded simulation of one weekday scored
each construction phase (extra commuter-hours are the score to lower).

Suggest up to 5 changes that could lower extra commuter-hours. Only these moves:
- shiftHours: move a phase's work to start at another hour (its length stays).
  Traffic peaks 09:00-10:00 and 18:00-19:00 and is lightest at night.
- addDiversion: send some vehicle classes (twoWheeler, car, bus, truck) of one
  or both directions ("ab", "ba") down an alternate route (altRouteId from the
  plan) during the phase's work hours, with a share from 0 to 1.
- changeDiversion: change an existing diversion's share, classes, directions
  or route (diversionIndex counts the phase's diversions from 0).
Never remove work or reopen lanes. Buses carry about 40 people, so diverting
them costs a lot; heavy diversion also slows the alternate route's own traffic.
Each suggestion: a short title in plain words, why it should help in one
sentence with the numbers it rests on, and 1 to 3 changes. Use phase ids and
route ids exactly as in the plan's changes, but in titles and reasons name
phases and routes by their names, never their ids, and say "towards
<road.toName>" or "towards <road.fromName>" instead of "ab" or "ba".
Do not suggest what the plan already does.
Write every title and reason in ${language}; keep the JSON keys, ids and
enum values in English, and numbers in 0-9 digits.

${digestJson}`;

/** Gemini's suggestions for a plan and its results; measured by the caller. */
export async function suggestChanges(digest: unknown, language: Language = "en"): Promise<Suggestion[]> {
  const written = LANGUAGES.find(({ code }) => code === language)!.gemini;
  const response = await geminiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: [{ role: "user", parts: [{ text: PROMPT(JSON.stringify(digest), written) }] }],
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(AnswerSchema),
    },
  });
  return AnswerSchema.parse(JSON.parse(response.text ?? "")).suggestions;
}
