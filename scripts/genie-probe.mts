/**
 * One short Genie 4 session from a photo, to check access and look at the
 * output: `npx tsx --env-file=.env.local scripts/genie-probe.mts <seed.jpg> <outDir>`.
 * Walks forward, looks left, then right; saves every 12th frame. About $1.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { GoogleGenAI } from "@google/genai";

const [seedPath, outDir] = process.argv.slice(2);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const started = Date.now();
const at = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;

// The SDK's interactions.create rejects genie-4 (404); the REST call works.
const created = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
  body: JSON.stringify({ model: "genie-4" }),
});
const interaction = (await created.json()) as { id: string };
if (!created.ok) throw new Error(JSON.stringify(interaction));
console.log(at(), "interaction", interaction.id);
const session = await ai.interactions.connect(interaction.id, { transport: "websocket", api_version: "v1beta" });
await session.send({
  event_type: "world_setup",
  world_prompt: {
    text: "A busy road in Pune, India under an elevated metro viaduct under construction, with traffic, two-wheelers, auto-rickshaws and barricades. Realistic, daytime.",
  },
  reference_image: { mime_type: "image/jpeg", data: readFileSync(seedPath).toString("base64") },
} as never);

const plan: [number, string][] = [
  [0, "key_w"], [3000, "arrow_left"], [5500, "arrow_right"], [8000, ""],
];
let frames = 0;
let shapeShown = false;
// Hard stop: never bill past 40 s whatever happens.
const guard = setTimeout(() => {
  console.log(at(), "guard: cancelling");
  void session.cancel();
}, 40_000);
let firstFrameAt = "";
let stepIndex = -1;
let held = "";
let done = false;
const timer = setInterval(async () => {
  if (!firstFrameAt || done) return;
  const elapsed = Date.now() - Date.parse(firstFrameAt);
  while (stepIndex + 1 < plan.length && elapsed >= plan[stepIndex + 1][0]) {
    stepIndex++;
    if (held) await session.send({ event_type: "user_action", action: "key_up", input: held } as never);
    held = plan[stepIndex][1];
    if (held) await session.send({ event_type: "user_action", action: "key_down", input: held } as never);
    console.log(at(), "action", held || "stop");
    if (!held) {
      done = true;
      await session.complete();
    }
  }
}, 100);

for await (const event of session.receive() as AsyncGenerator<{ event_type?: string; delta?: { type?: string; data?: string } }>) {
  const type = event.event_type;
  if (type === "step.delta" && !shapeShown) {
    shapeShown = true;
    console.log(at(), "delta shape", JSON.stringify(event, (k, v) => (typeof v === "string" && v.length > 80 ? `<${v.length} chars>` : v)).slice(0, 600));
  }
  if (type === "step.delta" && event.delta?.type === "video") {
    if (!firstFrameAt) {
      firstFrameAt = new Date().toISOString();
      console.log(at(), "first frame");
    }
    if (frames % 12 === 0) writeFileSync(`${outDir}/f${String(frames).padStart(4, "0")}.jpg`, Buffer.from(event.delta.data ?? "", "base64"));
    frames++;
  } else if (type !== "step.delta") {
    console.log(at(), type, JSON.stringify(event).slice(0, 300));
  }
}
clearInterval(timer);
clearTimeout(guard);
console.log(at(), `ended: ${frames} frames`);
