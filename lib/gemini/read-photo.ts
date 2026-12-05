import "server-only";
import { z } from "zod";
import { geminiClient, TEXT_MODEL } from "./client";

/** What Gemini can tell about the road from one photo. */
export const RoadReadingSchema = z.object({
  isRoad: z.boolean().describe("Whether the photo shows a road that vehicles drive on"),
  name: z
    .string()
    .describe("The road's name if a sign, landmark or text in the photo shows it, else an empty string"),
  lanesAway: z
    .number()
    .int()
    .min(0)
    .max(5)
    .describe("Traffic lanes carrying vehicles away from the camera"),
  lanesToward: z
    .number()
    .int()
    .min(0)
    .max(5)
    .describe("Traffic lanes carrying vehicles towards the camera; 0 if the road is one-way"),
  divided: z.boolean().describe("Whether a median or divider separates the two directions"),
  notes: z
    .string()
    .describe("One or two sentences: what you could see clearly, and what you had to guess"),
});
export type RoadReading = z.infer<typeof RoadReadingSchema>;

const PROMPT = `This photo was taken at a road in an Indian city where construction will close lanes.
Count the marked or effectively used traffic lanes in each direction. Indian roads often have faded markings: when markings are missing, estimate lanes from the carriageway width (about 3.5 m per lane) and how vehicles are spread across it.
"Away" means vehicles moving away from the camera, "toward" means vehicles coming towards it. If you cannot tell the direction of a carriageway, count it as away.
Do not count footpaths, parking or service roads. If the photo does not show a road, set isRoad to false and the lane counts to 0.`;

/**
 * Reads lane counts and the road's name from a site photo with Gemini's
 * structured output. One call; the 429 retries come from the client.
 */
export async function readRoadPhoto(bytes: Buffer, mimeType: string): Promise<RoadReading> {
  const response = await geminiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: [
      {
        role: "user",
        parts: [{ inlineData: { mimeType, data: bytes.toString("base64") } }, { text: PROMPT }],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(RoadReadingSchema),
    },
  });
  return RoadReadingSchema.parse(JSON.parse(response.text ?? ""));
}
