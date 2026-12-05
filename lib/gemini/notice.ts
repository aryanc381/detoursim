import "server-only";
import { z } from "zod";
import { geminiClient, TEXT_MODEL } from "./client";

const Message = z.object({
  headline: z.string().describe("One line naming the road and what changes, like a newspaper notice headline"),
  message: z.string().describe("Two or three plain sentences to the public: what work, where, when, and how traffic is diverted"),
  advice: z.array(z.string()).min(2).max(4).describe("Short practical advice to commuters, one line each"),
});
export const NoticeTextSchema = z.object({ marathi: Message, english: Message });
export type NoticeText = z.infer<typeof NoticeTextSchema>;

const PROMPT = (facts: string) => `
Write the public part of a traffic diversion notice for road work in Pune,
India, in Marathi (Devanagari) and in English, saying the same thing in each.
Write like a municipal or traffic police notice: calm, plain, specific, no
slogans. Use only the facts below; say nothing about dates, fines or
authorities, which are filled in by hand. In Marathi, write place and road
names in Marathi script. Mention the expected delay only as the simulation
gives it, as an estimate.

${facts}`;

/** The headline, message and advice of a notice, from the facts the page shows. */
export async function writeNotice(facts: unknown): Promise<NoticeText> {
  const response = await geminiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: [{ role: "user", parts: [{ text: PROMPT(JSON.stringify(facts, null, 1)) }] }],
    config: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(NoticeTextSchema) },
  });
  return NoticeTextSchema.parse(JSON.parse(response.text ?? ""));
}
