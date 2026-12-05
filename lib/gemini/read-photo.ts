import "server-only";
import { LANGUAGES, type Language } from "@/lib/i18n/languages";
import { z } from "zod";
import { geminiClient, TEXT_MODEL } from "./client";

/** What Gemini can tell about the road from one photo. */
export const RoadReadingSchema = z.object({
  isRoad: z.boolean().describe("Whether the photo shows a road that vehicles drive on"),
  name: z
    .string()
    .describe(
      "The road's name only if a road sign or direction board in the photo shows it; never a building, shop or area name. Else an empty string",
    ),
  awayVisible: z
    .boolean()
    .describe("Whether the carriageway with vehicles moving away from the camera is visible enough to count"),
  lanesAway: z.number().int().min(0).max(5).describe("Lanes carrying vehicles away from the camera; 0 if not visible"),
  towardVisible: z
    .boolean()
    .describe("Whether the carriageway with vehicles coming towards the camera is visible enough to count"),
  lanesToward: z.number().int().min(0).max(5).describe("Lanes carrying vehicles towards the camera; 0 if not visible"),
  oneWay: z
    .boolean()
    .describe("True only if signs, markings or the layout clearly show the whole road is one-way"),
  divided: z.boolean().describe("Whether a median or divider separates the two directions"),
  notes: z.string().describe("One or two sentences: what you could see clearly, and what you had to guess"),
});
export type RoadReading = z.infer<typeof RoadReadingSchema>;

const PROMPT = `This photo was taken at a road in an Indian city where construction will close lanes. Traffic in India keeps left.
Count the marked or effectively used traffic lanes in each direction. Indian roads often have faded markings: when markings are missing, estimate lanes from the carriageway width (about 3.5 m per lane) and how vehicles are spread across it.
"Away" means vehicles moving away from the camera, "toward" means vehicles coming towards it.
A carriageway that is hidden, behind barriers or out of frame is not visible: set its visible flag to false and its lanes to 0. Do not guess that a road is one-way just because only one side is visible.
Do not count footpaths, parking or service roads. If the photo does not show a road, set isRoad to false.`;

/**
 * Reads lane counts and the road's name from a site photo with Gemini's
 * structured output. One call; the 429 retries come from the client.
 */
export async function readRoadPhoto(bytes: Buffer, mimeType: string, language: Language = "en"): Promise<RoadReading> {
  const written = LANGUAGES.find(({ code }) => code === language)!.gemini;
  const prompt = language === "en" ? PROMPT : `${PROMPT}

Write the notes in ${written}; keep the road's name as it is signed.`;
  const response = await geminiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: [
      {
        role: "user",
        parts: [{ inlineData: { mimeType, data: bytes.toString("base64") } }, { text: prompt }],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(RoadReadingSchema),
    },
  });
  return RoadReadingSchema.parse(JSON.parse(response.text ?? ""));
}
