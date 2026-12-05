# DetourSim v1: implementation guide

How to build what [SPEC.md](SPEC.md) describes, step by step, in one 4–6 hour sitting. Read the spec first for the why. This file is the how: file layout, types, the simulation algorithm with its numbers, the database, the API contracts, the Gemini calls, the deploy, and the order to build it in.

Facts here were checked on 5 December 2026 against the installed packages, the Next.js 16.5 docs bundled in `node_modules/next/dist/docs/`, the Gemini API docs, and the ada-twin repository (`../ada-twin`), whose patterns we reuse where they fit.

## 0. Change from the spec: Veo is gone, use Gemini Omni

The spec names Veo 3.1 Fast. **All Veo 3.1 preview models in the Gemini API were shut down on 22 October 2026** (`veo-3.1-generate-preview`, `veo-3.1-fast-generate-preview`, `veo-3.1-lite-generate-preview`). Veo 3.1 GA lives only on Google Cloud's enterprise platform now.

The Gemini API's replacement is **`gemini-omni-1.2-flash`** (stable, November 2026), called through the **Interactions API**. It takes an image plus text and returns a 3–15 s MP4, at about $0.07 per second at 720p (about $0.56 for an 8 s clip), or $0.023 per second at 360p. Everything below uses Omni. The spec's "render one clip per phase, reuse it, fall back to the 2D view" design is unchanged.

## 1. Stack and versions

| Piece | Choice | Notes |
| --- | --- | --- |
| App | Next.js 16.5.0, React 19.3, App Router | Already scaffolded. `cacheComponents: true` is on in `next.config.ts`; see §7. |
| Language | TypeScript 5 | |
| Styling | Tailwind 4 (already wired) | Legible, not pretty. |
| Database | Neon Postgres via `@neondatabase/serverless` 1.2 + `drizzle-orm` 0.45 + `drizzle-kit` 0.31 | Same as ada-twin's production driver (`drizzle-orm/neon-http`). |
| Validation | `zod` 4.6 | Also turns the photo-reader schema into JSON Schema for Gemini. |
| AI | `@google/genai` 3.7 for the photo reader; plain `fetch` to the Interactions REST endpoint for Omni | The REST shape is documented; the SDK's Omni helpers are not pinned to a version we could confirm. |
| Tests | `vitest` 5.1 | Only the simulation. |
| Deploy | Cloud Run, `asia-south1`, standalone Next build in a Dockerfile | §13. |

Install:

```bash
pnpm add drizzle-orm @neondatabase/serverless zod @google/genai
pnpm add -D drizzle-kit vitest dotenv
```

## 2. Environment variables

`.env.local` on the machine that runs `pnpm dev`. Never committed (`.env*` is gitignored).

| Variable | Used by | Value |
| --- | --- | --- |
| `DATABASE_URL` | server, drizzle-kit | Neon connection string (pooled), the same for dev and prod. |
| `GEMINI_API_KEY` | server | From Google AI Studio. Paid tier is needed for Omni. |
| `GEMINI_MODEL` | photo reader | Optional. Default `gemini-3.5-flash` (ada-twin's default, a pinned id rather than an alias). |
| `VIDEO_MODEL` | renderer | Optional. Default `gemini-omni-1.2-flash`. |

`drizzle.config.ts` loads `.env.local` explicitly (drizzle-kit does not read Next's env files): `dotenv.config({ path: ".env.local" })`.

## 3. File layout

```
app/
  layout.tsx                    root layout (scaffold)
  page.tsx                      list of sites + "Sample site" + "New site" (server component, §7)
  sites/[id]/page.tsx           thin server shell: awaits params, renders <SiteEditor id=...>
  sample/page.tsx               renders <SiteEditor sample /> from the bundled sample, no DB
  api/
    read-photo/route.ts         POST: photo -> road reading (Gemini)
    sites/route.ts              GET list, POST create
    sites/[id]/route.ts         GET one (plan JSON), PUT update
    sites/[id]/photo/route.ts   GET photo bytes
    sites/[id]/render/route.ts  POST render a phase (Omni)
    renders/[id]/route.ts       GET clip bytes (video/mp4)
components/
  site-editor.tsx               "use client": the whole one-page editor
  results-table.tsx             "use client"
  queue-view.tsx                "use client": the 2D canvas
lib/
  plan.ts                       Plan types + zod schemas (shared by client and server)
  sample.ts                     the University Chowk sample Plan
  sim/
    random.ts                   copied from ada-twin packages/sim/src/random.ts, plus poisson()
    demand.ts                   weekday curve, PCU and occupancy tables
    simulate.ts                 simulate() and compare()
    simulate.test.ts            the three behaviour tests
  db/
    schema.ts                   drizzle tables
    client.ts                   db instance (server only)
  gemini/
    read-photo.ts               photo reader
    render.ts                   Omni prompt + call
drizzle.config.ts
Dockerfile
.dockerignore
```

Everything under `lib/sim` and `lib/plan.ts` is pure TypeScript with no Node or browser APIs, so it runs in the browser, on the server and in Vitest.

## 4. The plan model (`lib/plan.ts`)

One `Plan` document per site, stored as `jsonb`. These types are the contract between the editor, the API, the database and the simulation.

```ts
export type Direction = "ab" | "ba";              // A→B and B→A, named in the road form
export type VehicleClass = "twoWheeler" | "car" | "bus" | "truck";

export interface Road {
  name: string;                                   // "Ganeshkhind Road at University Chowk"
  fromName: string;                               // what A is, e.g. "Shivajinagar"
  toName: string;                                 // what B is, e.g. "Aundh"
  lanes: Record<Direction, number>;               // 1–5 per direction
  lengthKm: number;                               // length of the work zone stretch, default 1
  speedKph: number;                               // free-flow speed, default 30
}

export interface AltRoute {
  id: string;
  name: string;                                   // "Pashan Road"
  lengthKm: number;                               // end to end, as a diverted vehicle drives it
  lanes: number;                                  // per direction
  speedKph: number;                               // free-flow, default 25
  backgroundPeakVph: number;                      // its own traffic at the peak hour, per direction
}

export interface Demand {
  peakVph: Record<Direction, number>;             // vehicles/hour at the peak hour
  mix: Record<VehicleClass, number>;              // shares, summing to 1
}

export interface WorkHours { start: number; end: number } // hours 0–24; start > end wraps midnight; {0,24} = all day

export interface Diversion {
  id: string;
  classes: VehicleClass[];
  share: number;                                  // 0–1
  altRouteId: string;
  directions: Direction[];
  hours: WorkHours;                               // when the rule applies
}

export interface Phase {
  id: string;
  name: string;
  closedLanes: Record<Direction, number>;         // how many lanes closed, 0..lanes-1 (one lane must stay open)
  hours: WorkHours;
  diversions: Diversion[];
}

export interface Plan {
  road: Road;
  altRoutes: AltRoute[];                          // 0–2
  demand: Demand;
  phases: Phase[];
}
```

Simplification: a phase closes a **number** of lanes per direction, not specific lane indices. The queue model cannot tell lane 1 from lane 3, so indices would add UI without changing results.

The zod schema `PlanSchema` mirrors these types with the bounds above (lanes 1–5, closedLanes < lanes, share 0–1, mix sums to 1 ± 0.01). The API validates every `Plan` it receives with it. Ids are `crypto.randomUUID()` made in the browser.

## 5. The simulation (`lib/sim`)

### 5.1 Interface

```ts
export interface RunResult {
  vehicles: number;                               // vehicles that arrived at the work zone in the day
  avgExtraDelayMin: number;                       // vs baseline, over all vehicles incl. diverted
  worstQueueM: number;
  worstQueueAt: string;                           // "08:47"
  worstQueueDirection: Direction;
  extraCommuterHours: number;                     // people-hours per day vs baseline, incl. alt-route spillover
  diverted: number;
  altRoutes: { id: string; peakExtraMin: number }[]; // how much slower each alt route got at its worst hour
  queueByMinute: Record<Direction, Float32Array>; // 1440 values, metres, for the 2D view
  peakHour: number;                               // hour of the worst queue, for the render
}

export interface PhaseComparison {
  phaseId: string;
  withoutDiversions: RunResult;
  withDiversions: RunResult | null;               // null when the phase has no rules
}

export interface Comparison { baseline: RunResult; phases: PhaseComparison[] }
export function compare(plan: Plan, seed?: number): Comparison;
```

`compare` runs the baseline once, then each phase without and with its diversions, all on `seed` (default `20261205`). The UI calls only `compare`. Internally there is one function, `simulateDay(plan, phase | null, withDiversions, seed)`, which returns raw per-vehicle waits; `compare` turns those into `RunResult`s against the baseline.

### 5.2 Constants (`lib/sim/demand.ts`)

| Constant | Value | Source or reason |
| --- | --- | --- |
| Weekday curve (share of peak, hours 0–23) | `[0.10,0.06,0.05,0.05,0.08,0.18,0.40,0.70,0.95,1.00,0.85,0.70,0.65,0.65,0.68,0.72,0.82,0.95,1.00,0.92,0.70,0.45,0.28,0.16]` | Two peaks (9–10, 18–19), typical urban Indian weekday. An assumption, labelled as one in the UI. |
| PCU per vehicle | two-wheeler 0.5, car 1.0, bus 2.2, truck 2.2 | IRC:106-1990, urban roads. |
| Occupancy (people per vehicle) | two-wheeler 1.2, car 1.8, bus 40, truck 1.2 | An assumption, for commuter-hours. |
| Saturation flow per open lane | 1500 PCU/h | Urban midblock, mixed traffic. |
| Work zone factor | 0.8 on the remaining lanes while any lane in that direction is closed | Merging and narrowing at the barricade. |
| Space per queued PCU | 7 m | For queue length. |
| BPR | t = t0 × (1 + 0.15 × (v/c)⁴) | Standard Bureau of Public Roads function. |

### 5.3 Randomness

Copy `createStreams` and `createRandom` from `../ada-twin/packages/sim/src/random.ts` (mulberry32 seeded by FNV-1a over `${seed}:${name}`). Add one function:

```ts
// Knuth's method; fine for the small per-second means here (< 3).
export function poisson(random: Random, mean: number): number {
  const limit = Math.exp(-mean);
  let k = 0, p = random.next();
  while (p > limit) { k++; p *= random.next(); }
  return k;
}
```

Stream names keep runs comparable. Arrivals draw from `arrive:${direction}:${class}`. Diversion coin flips draw from `divert:${direction}:${class}`. The baseline, the plain phase and the diverted phase therefore see **exactly the same arrivals**, and adding a diversion changes nothing else.

### 5.4 The day, second by second

For each direction separately (directions do not interact):

1. **Arrivals.** For each second `s` (0–86399), hour `h = floor(s/3600)`, and each class: `mean = peakVph[dir] × curve[h] × mix[class] / 3600`; `n = poisson(stream, mean)`. Each arrival is a vehicle `{ t: s, class, pcu }`.
2. **Diversion.** If `withDiversions`, the phase is active at `s`, and a rule matches (its classes include the class, its directions include `dir`, its hours include `h`): flip `divertStream.next() < rule.share`. A diverted vehicle leaves the work zone. Record `{ t, class, altRouteId }` and stop. The first matching rule wins.
3. **Capacity this second.** `open = lanes[dir] − (phaseActive ? closedLanes[dir] : 0)`. `factor = open < lanes[dir] ? 0.8 : 1`. `capacityPerSecond = open × 1500 × factor / 3600` (PCU).
4. **Serve the queue.** The queue is a FIFO array with a head index (no `shift()`, which is O(n)). `credit += capacityPerSecond`. While the queue is non-empty and `credit ≥ head.pcu`: pop the head, `credit −= head.pcu`, and record `wait = s − head.t`. If the queue is empty, cap `credit` at `capacityPerSecond` so idle seconds do not bank capacity.
5. **Queue length.** `queuedPcu × 7 / lanes[dir]` metres (the queue spreads across the full road width upstream of the barricade). Keep the running maximum and its time. Every 60 s, write the value into `queueByMinute[dir]`.

Vehicles still queued at midnight are served by running past 86399 until the queue empties. Their waits count; no new arrivals come.

A phase is active at hour `h` when `hours` covers `h` (`start ≤ h < end`, or wrapping when `start > end`). Night work 22–06 is `{start: 22, end: 6}`.

### 5.5 Diverted vehicles and the alternate route

Diverted vehicles never queue at the work zone. After the second-by-second pass:

1. Per alternate route and hour: `v = backgroundPeakVph × curve[h] + divertedPcuInHour` (PCU/h, per direction; use the busier direction), `c = lanes × 1500`.
2. `t0 = lengthKm / speedKph × 60` minutes. `t(h) = t0 × (1 + 0.15 × (v/c)⁴)`. `tBackground(h)` is the same without the diverted PCU.
3. A diverted vehicle's extra delay is `t(h) − workZoneFreeFlowMin`, where `workZoneFreeFlowMin = road.lengthKm / road.speedKph × 60`. Floor at 0.
4. **Spillover.** The alternate route's own traffic also loses time: `backgroundVehiclesInHour × (t(h) − tBackground(h))`. This counts toward `extraCommuterHours` (at car occupancy). It is the number that shows a diversion simply moving the jam.
5. `altRoutes[].peakExtraMin = max over h of (t(h) − tBackground(h))`.

### 5.6 Metrics against the baseline

The baseline is `simulateDay(plan, null, false, seed)`: all lanes open all day, no diversions.

- Every vehicle is identified by `(direction, class, arrival index)`. Its extra delay is its wait in this run minus its wait in the baseline. A diverted vehicle's is its alternate-route extra delay minus its baseline wait. Because arrivals are identical, this pairing is exact.
- `avgExtraDelayMin = Σ extra / vehicles / 60`.
- `extraCommuterHours = (Σ extra × occupancy[class] + spillover) / 3600`.
- `worstQueueM`, `worstQueueAt`, `worstQueueDirection` and `peakHour` come from §5.4 step 5.

### 5.7 Performance

About 86,400 seconds × 2 directions × 4 classes is about 700k Poisson draws, plus 50–80k vehicles for a busy road. That runs in well under 100 ms in the browser. `compare` with three phases makes about 7 runs, so about half a second in total. Run it in the click handler; no Web Worker needed.

## 6. The sample site (`lib/sample.ts`)

The University Chowk corridor during the flyover and metro work. It is bundled in the app so the demo works offline and without the database.

```ts
export const SAMPLE_PLAN: Plan = {
  road: { name: "Ganeshkhind Road at University Chowk", fromName: "Shivajinagar", toName: "Aundh / Baner",
          lanes: { ab: 3, ba: 3 }, lengthKm: 1.2, speedKph: 30 },
  altRoutes: [
    { id: "pashan", name: "Pashan Road", lengthKm: 3.4, lanes: 2, speedKph: 25, backgroundPeakVph: 1400 },
    { id: "senapati", name: "Senapati Bapat Road", lengthKm: 4.1, lanes: 2, speedKph: 25, backgroundPeakVph: 1800 },
  ],
  demand: { peakVph: { ab: 3300, ba: 3000 }, mix: { twoWheeler: 0.62, car: 0.28, bus: 0.04, truck: 0.06 } },
  phases: [
    { id: "p1-day", name: "Phase 1: one lane closed, daytime", closedLanes: { ab: 1, ba: 0 },
      hours: { start: 8, end: 20 }, diversions: [] },
    { id: "p1-night", name: "Phase 1: one lane closed, night", closedLanes: { ab: 1, ba: 0 },
      hours: { start: 22, end: 6 }, diversions: [] },
    { id: "p1-day-trucks", name: "Phase 1: daytime + truck ban", closedLanes: { ab: 1, ba: 0 },
      hours: { start: 8, end: 20 },
      diversions: [{ id: "d1", classes: ["truck"], share: 1, altRouteId: "pashan",
                     directions: ["ab"], hours: { start: 8, end: 20 } }] },
  ],
};
```

The volumes and lengths are plausible placeholders, not counts. Label them as such in the demo. Tuned in step 1 (`pnpm sample-report`): daytime closure gives a 1.3 km queue at 19:53 and about 6,600 extra commuter-hours a day, the same work at night about 4, and daytime with a truck ban about 360 (1,900 trucks via Pashan Road). That contrast is the demo's headline.

Two lessons from tuning. The model has no drivers who give up and pick another road, so when demand stays above capacity the queue grows without limit (two of three lanes closed gave a 33 km queue); keep sample phases near capacity. And diverting buses costs 40 people per bus on the detour, which swamps a truck ban, so the sample bans trucks only.

The sample photo goes in `public/sample/university-chowk.jpg`. Any photo of a multi-lane Pune arterial works; use one you took or are licensed to use.

## 7. Next.js 16 specifics

From the bundled docs (`node_modules/next/dist/docs/app/`):

- **Cache Components is on.** A server component that reads uncached data (a DB query) must sit inside `<Suspense>`, or the dev overlay flags a "blocking route". `app/page.tsx` wraps its site list in `<Suspense fallback={<p>Loading…</p>}>`. The site page avoids the question entirely: it is a thin server shell, and the client editor fetches through the route handlers.
- **Route Handlers are dynamic by default.** The `export const dynamic` option is **not supported** with Cache Components. We cache nothing, so nothing to add.
- **`params` is a Promise.** Pages use `const { id } = await params`. Route handlers type their context with the global `RouteContext<'/api/sites/[id]'>` helper and also await `ctx.params`.
- **Standalone output** for Docker: add `output: "standalone"` to `next.config.ts`. The build writes `.next/standalone/server.js`, which does not copy `public/` or `.next/static`, so the Dockerfile copies them (§13). It honours `PORT` and `HOSTNAME`.
- **Env files in standalone.** `next build` copies a `.env` or `.env.production` into the standalone folder, but not `.env.local`. We keep secrets only in `.env.local` locally and in Cloud Run environment variables in production, and exclude `.env*` from the Docker context.
- Mark `lib/db/*` and `lib/gemini/*` with `import "server-only"` so they never reach the client bundle.

## 8. Database (`lib/db`)

### 8.1 Schema

Drizzle 0.45 has no built-in `bytea` column, so we define one with `customType`:

```ts
import { customType, jsonb, pgEnum, pgTable, text, timestamp, uuid, index } from "drizzle-orm/pg-core";
import type { Plan } from "@/lib/plan";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const sites = pgTable("sites", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  photo: bytea("photo"),
  photoMime: text("photo_mime"),
  plan: jsonb("plan").$type<Plan>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const renderStatus = pgEnum("render_status", ["rendering", "ready", "failed"]);

export const renders = pgTable("renders", {
  id: uuid("id").primaryKey().defaultRandom(),
  siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  phaseId: text("phase_id").notNull(),
  promptHash: text("prompt_hash").notNull(),   // sha256 of the prompt: same prompt, same clip
  prompt: text("prompt").notNull(),
  status: renderStatus("status").notNull().default("rendering"),
  error: text("error"),
  video: bytea("video"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("renders_site_prompt").on(t.siteId, t.promptHash)]);
```

The neon-http driver returns `bytea` as a hex string (`\x…`) instead of a Buffer. Give the custom type a `fromDriver` that handles both: `(v) => Buffer.isBuffer(v) ? v : Buffer.from(String(v).slice(2), "hex")`. Check this on the first photo round-trip.

### 8.2 Client

```ts
import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";
export const db = drizzle({ client: neon(process.env.DATABASE_URL!), schema });
```

This is the same driver ada-twin uses in production: every query is one HTTPS request to Neon, which pools connections itself. It suits Cloud Run's scale-to-zero, and we need no transactions.

### 8.3 Schema changes

`pnpm drizzle-kit push` against the Neon database. It is a hackathon and dev and prod share one database, so we skip migration files (ada-twin's `db:push` script does the same). Add `"db:push": "drizzle-kit push"` to `package.json`.

## 9. API contracts (`app/api`)

All JSON unless stated. Errors return `{ error: string }` with 400 (bad input), 404 or 502 (Gemini failed).

| Method and path | Request | Response |
| --- | --- | --- |
| `POST /api/read-photo` | `multipart/form-data`, field `photo` (JPEG/PNG/WebP, ≤ 10 MB) | `{ road: Partial<Road>, notes: string }` |
| `GET /api/sites` | | `{ sites: { id, name, updatedAt }[] }`, newest first |
| `POST /api/sites` | `multipart/form-data`: `name`, `plan` (JSON string), `photo` (optional file) | `{ id }` |
| `GET /api/sites/[id]` | | `{ id, name, plan, hasPhoto, renders: { id, phaseId, promptHash, status }[] }` |
| `PUT /api/sites/[id]` | JSON `{ name, plan }` | `{ ok: true }` |
| `GET /api/sites/[id]/photo` | | the image bytes with `Content-Type` from `photo_mime` |
| `POST /api/sites/[id]/render` | JSON `{ phaseId, prompt }` | `{ renderId, status }`; waits for Omni (up to about 2 minutes) |
| `GET /api/renders/[id]` | | `video/mp4` bytes, `Cache-Control: public, max-age=31536000, immutable` |

The browser builds the render prompt (§11.2), because only it has the simulation results. The server hashes it, returns the existing render when `(siteId, promptHash)` already exists, and otherwise inserts a `rendering` row, calls Omni, and updates the row to `ready` with the video or `failed` with the error.

There is no auth. Anyone with the URL can call every route. This was accepted for the demo; the only spending guard is that a render happens on a button press and an identical prompt is never rendered twice.

## 10. Gemini calls (`lib/gemini`)

### 10.1 Photo reader (`read-photo.ts`)

The pattern follows ada-twin's `packages/agent/src/model.ts`: `GoogleGenAI` with `{ vertexai: false, apiKey }` (explicit, so a stray Vertex variable cannot reroute it), retrying only on 429, and the image sent as `inlineData`.

```ts
const RoadReading = z.object({
  name: z.string().describe("Road name if a sign or landmark shows it, else empty"),
  lanes: z.object({ ab: z.number().int().min(1).max(5), ba: z.number().int().min(0).max(5) }),
  divided: z.boolean().describe("Is there a median or divider"),
  notes: z.string().describe("One sentence: what you could and could not see"),
});

const response = await client.models.generateContent({
  model: process.env.GEMINI_MODEL ?? "gemini-3.5-flash",
  contents: [{ role: "user", parts: [
    { inlineData: { mimeType, data: bytes.toString("base64") } },
    { text: "This is a photo of a road in an Indian city where construction will close lanes. Count the traffic lanes in each direction. Direction ab is traffic moving away from the camera, ba is traffic coming towards it. If the road is one-way, ba is 0. Answer in JSON." },
  ]}],
  config: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(RoadReading) },
});
const reading = RoadReading.parse(JSON.parse(response.text ?? ""));
```

The route maps the reading to `Partial<Road>`. The form shows it pre-filled with a line "Read from the photo; check before simulating", and the user corrects it. One call per upload, no automatic retries beyond 429.

### 10.2 Renderer (`render.ts`): Gemini Omni 1.2 Flash

Called with plain `fetch` against the documented REST endpoint, so we don't depend on which SDK release added the Interactions helpers:

```ts
const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
  body: JSON.stringify({
    model: process.env.VIDEO_MODEL ?? "gemini-omni-1.2-flash",
    input: [
      { type: "image", data: photo.toString("base64"), mime_type: photoMime },
      { type: "text", text: prompt },
    ],
    response_format: { type: "video", aspect_ratio: "16:9", resolution: "720p", duration: "8s" },
  }),
  signal: AbortSignal.timeout(240_000),
});
const interaction = await res.json();
// The finished clip: steps[].content[] item with type "video", mime_type "video/mp4", data (base64).
const clip = interaction.steps?.flatMap((s: any) => s.content ?? [])
  .find((c: any) => c.type === "video" && c.data);
if (interaction.status !== "completed" || !clip) throw new Error(interaction.error?.message ?? `Omni returned ${interaction.status}`);
return Buffer.from(clip.data, "base64");
```

Notes from the docs:

- Field names are **snake_case** (`mime_type`, `aspect_ratio`) in the REST body. `duration` is a string with an `s` suffix, `"3s"`–`"15s"` (default `"10s"`). `aspect_ratio` is `"16:9"` or `"9:16"`. `resolution` is `"360p"`, `"720p"` (the default), `"1080p"` or `"4k"`.
- With one image, Omni treats it as the starting frame (`image_to_video`). The docs' own examples don't set the task explicitly.
- **Verified on 5 Dec 2026:** the call is synchronous. It returns HTTP 200 with `status: "completed"` and the MP4 inline (base64) in `steps[].content[]`, after a `thought` step. Timings: 4 s at 360p took 21 s (about 2 MB); 8 s at 720p took 45 s (6.75 MB). No polling needed. Neon's HTTP driver round-tripped 4, 12 and 24 MB `bytea` values intact, so clips are capped at 24 MB.
- Cost at 720p, 8 s: about $0.56 per clip. Use `"360p"` while developing (about $0.18).

## 11. The page (`components/site-editor.tsx`)

One client component, laid out top to bottom. Plain HTML controls with Tailwind spacing.

### 11.1 Sections

1. **Photo.** A file input, then a preview. On a new site, choosing a file calls `/api/read-photo` and pre-fills the road form. On the sample, the bundled photo.
2. **Road.** Name, from and to names, lanes A→B and B→A, length, speed.
3. **Alternate routes.** Up to two rows: name, length, lanes, speed, background peak vph.
4. **Demand.** Peak vph per direction and four mix inputs (percent, must total 100).
5. **Phases.** A list. Each phase has a name, lanes closed per direction (a select limited to `lanes − 1`), work hours (start and end selects, plus an "all day" checkbox), and a nested list of diversions (class checkboxes, share %, route select, direction checkboxes, hours).
6. **Simulate.** A button runs `compare(plan)` and stores the result in state. Any edit clears the results, so stale numbers never show.
7. **Results table.** One row per phase, plus a "with diversions" row under phases that have rules. Columns: avg extra delay (min), worst queue (m, direction, time), extra commuter-hours/day, vehicles diverted, alt-route slowdown (min). A plain `<table>`.
8. **See it.** A phase select. If a `ready` render exists for the current prompt's hash, show `<video src="/api/renders/{id}" controls autoPlay muted loop>`. Otherwise show the 2D view and a "Render video (~$0.56)" button, disabled on the sample and while offline (`navigator.onLine`).
9. **Save.** A button that POSTs (new site) or PUTs. After the first save, the URL becomes `/sites/{id}` via `router.replace`.

### 11.2 The render prompt

The prompt is built from the phase and its `RunResult` at `peakHour`. It is deterministic, so the same plan gives the same text and the cache hits.

```
Fixed camera at exactly this viewpoint; keep the road, buildings and framing of the photo.
Animate realistic traffic on this road in Pune, India at {HH}:00 ({daylight|evening|night} lighting).
{closedLanes.ab} of {lanes.ab} lanes for traffic {toward/away} are closed by orange-and-white barricades with metro construction work behind them.
Traffic is {free-flowing|slow|heavily congested|at a standstill}: a queue of about {worstQueueM} metres before the barricades.
Mostly two-wheelers and cars{, with buses}{, with trucks} in the mix.
No text, captions, logos or people in close-up.
```

Congestion words by worst queue: under 50 m free-flowing, under 200 m slow, under 500 m heavily congested, otherwise at a standstill. Lighting: 06–17 daylight, 17–19 evening, otherwise night.

### 11.3 The 2D view (`queue-view.tsx`)

A `<canvas>` 800×240. Two horizontal strips (A→B and B→A), each drawn as `lanes` lane lines, with closed lanes hatched orange. The queue is a bar growing back from the barricade, in proportion to `queueByMinute[dir][minute]`, with dots for texture. A slider picks the minute, and a Play button advances it 10 minutes per animation frame from `peakHour − 1` to `peakHour + 2`. A label shows "08:47 · queue 420 m". About 80 lines of code; it does not need to be faithful, only readable.

## 12. Tests (`lib/sim/simulate.test.ts`)

Vitest, `pnpm vitest run`. Add `"test": "vitest run"` to `package.json`. Each test builds a small plan inline (one road, 2 lanes, 1 alternate route) and checks only what `compare` reports:

1. **Deterministic:** `compare(plan, 7)` twice gives equal results (compare everything except the typed arrays, then the arrays element by element).
2. **Closing a lane never helps:** a phase closing one lane all day has `avgExtraDelayMin ≥ 0` and `worstQueueM ≥` the worst baseline queue.
3. **A diversion relieves the work zone and loads the alternate route:** the same phase plus "100% of trucks and cars via the alternate route" has a lower `worstQueueM` than without the rule, `diverted > 0`, and `altRoutes[0].peakExtraMin > 0`.

These three sit at the one seam the spec allows. There are no UI, database or Gemini tests. ada-twin's simulation package has no tests to copy from.

## 13. Deploy to Cloud Run

### 13.1 Dockerfile

Three stages on `node:24-slim`. pnpm comes from corepack, which honours `packageManager: pnpm@11.25.0` in `package.json`.

```dockerfile
FROM node:24-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM node:24-slim AS run
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=8080
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 8080
CMD ["node", "server.js"]
```

`.dockerignore`: `node_modules`, `.next`, `.env*`, `.git`, `.agents`, `.claude`, `docs`.

Build it once locally before deploying (`docker build -t detoursim .`). Docker Desktop is installed on the dev PC. That catches standalone-tracing surprises in minutes rather than in a Cloud Build log.

### 13.2 Deploy

One-time setup, with the user's own Google Cloud project:

```bash
gcloud auth login
gcloud config set project <PROJECT_ID>
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

Each deploy:

```bash
gcloud run deploy detoursim --source . --region asia-south1 --allow-unauthenticated \
  --port 8080 --memory 1Gi --timeout 300 \
  --set-env-vars DATABASE_URL="<neon url>",GEMINI_API_KEY="<key>"
```

- `--timeout 300` (Cloud Run's default, stated explicitly) covers the synchronous Omni call. Raise it, up to 3600, if renders run longer.
- `--memory 1Gi` because the render route holds a photo and a clip in memory as base64.
- Environment variables in the command land in the service's configuration, visible to anyone with access to the project. For a hackathon that is acceptable. The cleaner route is Secret Manager with `--set-secrets`, if there is time.
- `gcloud run deploy` needs an interactive login. Run it on the laptop, or here with the `!` prefix.

## 14. Build order and checkpoints

Each step ends with something to show. Rough times assume about 5 hours.

| # | Step | Time | Done when |
| --- | --- | --- | --- |
| 1 | `lib/plan.ts`, `lib/sim/*`, `lib/sample.ts`, the tests | 1 h 15 | `pnpm test` passes. `pnpm sample-report` (`scripts/sample-report.ts`, run with tsx) prints the sample's comparison, and daytime is clearly worse than night. **Done.** |
| 2 | `/sample` page: the editor without saving, the results table, the 2D view | 1 h 15 | The sample page works with the network off. Edit lanes, re-simulate, numbers change. **Demo-able from here.** |
| 3 | Database: schema, `db:push`, the sites routes, Save and `/sites/[id]`, the list on `/` | 45 min | A site saves, reloads with the same results, and shows in the list. **Done.** |
| 4 | Photo reader: `/api/read-photo`, "New site from photo" | 30 min | Uploading a road photo pre-fills the lane counts. **Done.** The reading also reports `isRoad`, so a non-road photo is refused, and lanes are named away from / toward the camera (A → B is away). |
| 5 | Omni render: curl check first (§10.2), then the route, the button and the video | 45 min | One phase shows a generated clip; a second click reuses it. **Done.** The browser builds the prompt (`lib/render-prompt.ts`) and first asks the server with `lookupOnly`, so an existing clip shows without spending. The sample's photo is a CC BY 4.0 Wikimedia Commons image of the Ganeshkhind Road metro and flyover work, credited on the page. |
| 6 | Dockerfile, local `docker build`, `gcloud run deploy` | 30 min | The public URL serves the sample and a saved site. |

If time runs short, drop from the bottom: deploy before render, so a rough-but-public step 5 never blocks step 6.

## 15. What we take from ada-twin, and what we don't

| From ada-twin | Used here as |
| --- | --- |
| `packages/sim/src/random.ts` (`createStreams`, `createRandom`) | Copied verbatim into `lib/sim/random.ts`, plus `poisson`. |
| `packages/db/src/index.ts`, neon-http branch | The whole DB client (§8.2). |
| `packages/agent/src/model.ts`: `geminiSettings` (explicit `vertexai: false`), 429-only retry, `inlineData` image parts, pinned model id | The photo reader (§10.1). |
| `drizzle.config.ts` shape, `db:push` | Same, loading `.env.local`. |
| Pattern: deterministic seed per run so every option meets the same days | The core fairness rule (§5.3). |

Not taken: the discrete-event kernel (factories have machines and buffers, roads have lanes and queues), the agent crew, Better Auth, the monorepo and Turbo, R2 and World Labs. DetourSim is one Next.js app.

## 15. Walk the site with Genie 4 (added 5 Dec 2026)

`/walk` turns photos of a place into a world you move through: W A S D to move, arrow keys to look, and text to change the scene live.

- **One seed image.** Genie 4 takes exactly one 16:9 image in `world_setup`, so several photos become the start photo plus a description that Gemini writes from all of them, placing what the others show around the start view (`POST /api/walk/describe`, `lib/gemini/walk.ts`).
- **Session.** `POST /api/walk/session` creates the interaction over REST (`@google/genai` 3.7.0's `interactions.create` answers 404 for `genie-4`; the REST call works) and mints a token scoped to it. The browser keeps the `auth_tokens/` prefix and passes the token as `apiKey`; the SDK then connects with `InteractionWebRTCTransport`, which renders straight into a `<video>`. The API key never reaches the browser.
- **Why WebRTC.** Over WebSocket the frames are labelled `video/jpeg2000`; WebRTC gives a normal video track and Opus audio.
- **Seed size.** WebRTC control messages are capped at 64 KB, so the seed is cropped to 640×360 and its JPEG quality lowered until the base64 is under 60,000 characters.
- **Cost guard.** About $0.10 per streamed second, 120 s per session at most. The page counts down and completes the session at the chosen length, cancels it on `pagehide`, and the route caps new sessions per hour (`GENIE_SESSIONS_PER_HOUR`, default 20).
- **Measured.** First frame about 5–10 s after Start; 1280×720 at 24 fps. `scripts/genie-probe.mts` runs a short session from Node and saves frames.
