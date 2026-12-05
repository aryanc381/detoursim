# DetourSim v1 spec (hackathon cut)

Scope: a 4–6 hour build. Everything below is the minimum that shows the idea working end to end.

## Problem Statement

Metro, flyover and road-widening work closes lanes for months. Contractors plan the construction phases on paper (which lanes close, when, for how long) and traffic police approve the diversions, both using fixed traffic counts. Real traffic changes by the hour, so nobody knows what a plan will cost the city until the barricades go up and commuters are already stuck. In Pune this means plans revised again and again on live traffic ("diversions on a trial basis"), 2.5-hour commutes around Hinjewadi, and queues spilling onto side roads that navigation apps send everyone down.

The contractor and the traffic police have no way to try a construction plan before committing to it, and no way to compare two plans on the same traffic.

## Solution

DetourSim lets a contractor or traffic officer rehearse a construction plan before blocking the road.

1. **Upload a photo of the site.** Gemini reads the road from it (road name, lanes per direction) and the user corrects anything it got wrong. The user adds one or two alternate routes that traffic can be sent down.
2. **Set up the construction phases.** For each phase, mark which lanes close in each direction and the work hours (all day, or a window such as 22:00–06:00).
3. **Add diversions.** Rules like "trucks, 100%, via Pashan Road" belong to a phase.
4. **Simulate.** A seeded traffic simulation runs one weekday for every phase, with and without its diversions, on the same simulated traffic, against a no-construction baseline. Alternate routes slow down as diverted traffic loads them, so spillover shows up.
5. **Compare.** A table shows each plan's average extra delay, worst queue and when it forms, and extra commuter-hours per day.
6. **See it.** For any phase, "Render" turns the site photo into a short generated video of that phase at its peak hour, driven by what the simulation measured. When no video is available, a simple 2D view of the queue is shown instead.

The product compares **plans**, not routes. Navigation apps react to a jam that already exists, for one driver. DetourSim evaluates a closure that has not happened yet, for everyone, and the levers are the plan's: which lanes, which hours, which vehicle classes are diverted. The demo leads with the plan comparison, for example: "daytime closure: 4,200 extra commuter-hours a day; the same work at night: 300; daytime plus a morning truck ban: 1,900".

## User Stories

### Site setup

1. As a contractor, I want to upload a photo of the construction site, so that I do not have to draw the road by hand.
2. As a contractor, I want the tool to read the road name and the number of lanes in each direction from the photo, so that setup takes a minute.
3. As a contractor, I want to correct the road details the tool read, so that a wrong reading does not spoil the simulation.
4. As a contractor, I want to add one or two alternate routes with a name, length and lane count, so that I can test sending traffic elsewhere.
5. As a contractor, I want to set the peak traffic volume (vehicles per hour) for the road, so that the simulation matches the site's real load.
6. As a contractor, I want to set the vehicle mix (two-wheelers, cars, buses, trucks), so that the simulation reflects Pune traffic.
7. As a contractor, I want to save the site, so that I can come back to it and share the link with the traffic police.
8. As a traffic officer, I want to open a site from a link without signing in, so that I can review a contractor's plan straight away.
9. As a demo viewer, I want a ready-made sample site (University Chowk), so that I can try the tool without uploading anything, even offline.

### Phases

10. As a contractor, I want to add construction phases with a name, so that I can model the work as it will actually happen.
11. As a contractor, I want to mark which lanes close in each direction for a phase, so that the simulation knows how much road is left.
12. As a contractor, I want to set a phase's work hours (all day or a time window), so that I can see whether night work saves the city time.
13. As a contractor, I want all lanes open outside a phase's work hours, so that night-only work does not count against daytime traffic.
14. As a contractor, I want to edit and delete phases, so that I can try variations quickly.

### Diversions

15. As a traffic officer, I want to add a diversion rule to a phase, naming the vehicle classes, the share of them diverted and the alternate route, so that I can test a diversion before ordering it.
16. As a traffic officer, I want a phase to hold several diversion rules, so that I can divert trucks one way and buses another.
17. As a traffic officer, I want to see each phase both with and without its diversions, so that I know whether the diversion actually helps.
18. As a traffic officer, I want to see how much the alternate route slows down when traffic is sent down it, so that I do not just move the jam to a side road.

### Simulation and results

19. As a contractor, I want every phase to run on the same simulated traffic, so that the comparison between plans is fair.
20. As a contractor, I want a no-construction baseline, so that every number is shown as extra delay caused by the work.
21. As a contractor, I want the average extra delay per vehicle for each plan, so that I can tell how much each one hurts commuters.
22. As a traffic officer, I want the worst queue length and the time it forms, so that I know where and when to post marshals.
23. As a contractor, I want the extra commuter-hours per day for each plan, so that I have one number to rank plans by.
24. As a contractor, I want the number of vehicles diverted, so that I know how much traffic each diversion moves.
25. As a contractor, I want all results in one table, so that I can compare plans at a glance.
26. As a contractor, I want the same plan to always give the same numbers, so that I can trust and repeat the results.
27. As a demo viewer, I want results to appear in about a second, so that trying a change feels immediate.

### Seeing the phase

28. As a contractor, I want to render a short video of a phase at its peak hour, made from my own site photo, so that stakeholders can see what the plan will look like on the real road.
29. As a contractor, I want the video to reflect what the simulation measured (closed lanes, queue length, vehicle mix), so that the picture matches the numbers.
30. As a contractor, I want a rendered video saved and reused, so that I do not pay to generate it again.
31. As a contractor, I want a simple 2D view of the queue when there is no video or I am offline, so that I can always see the phase.
32. As a contractor, I want rendering to happen only when I press a button, so that browsing a site never spends money.

## Implementation Decisions

### Modules

- **Simulation** (pure, no I/O, runs in the browser). Interface: `simulate(plan, phase, withDiversions, seed) → result`, plus a baseline run with no phase. The result carries per-plan metrics and per-minute queue lengths for the 2D view. This is the core of the product and the only module with tests.
- **Plan model**. One document per site: road (name, lanes per direction), alternate routes (name, length in km, lanes, free-flow speed), demand (peak vehicles per hour per direction, vehicle mix), phases (name, closed lanes per direction, work hours), diversion rules per phase (vehicle classes, share %, alternate route, active hours). Validated with Zod at the API boundary.
- **Photo reader** (server). Sends the photo to Gemini with structured output and returns a partial road model the form pre-fills. One call per upload, no automatic retries.
- **Renderer** (server). Builds a prompt from the phase and its simulation result (closed lanes, worst queue length, vehicle mix, time of day), calls Gemini Omni 1.2 Flash (image to video, through the Interactions API) with the site photo and stores the clip. One clip per phase, at its peak hour.
- **Storage** (server). Drizzle over Neon.
- **UI**. A page for the sample site and saved sites, laid out top to bottom: photo and road form, alternate routes and demand, phases, diversions, results table, video or 2D view. Saving is explicit. No styling effort beyond legibility.

### Simulation model

- A queue model, not car-following. One simulated weekday at a 1-second step.
- Arrivals per direction and vehicle class are random but seeded, with one stream per name (mulberry32 seeded by FNV-1a over seed and name, the same approach as ada-twin's simulation). The volume follows one built-in weekday curve scaled to the peak vehicles per hour, with morning and evening peaks.
- Vehicle classes count in passenger-car units (IRC:106: two-wheeler 0.5, car 1.0, bus and truck 2.2). Each open lane discharges at a fixed saturation flow; a lane closed during work hours discharges nothing, and the work zone reduces the remaining lanes' flow. Vehicles that cannot pass wait in a queue whose length is shown in metres.
- Diverted vehicles leave the work-zone queue and take the alternate route, whose travel time grows with its load (BPR: free-flow time × (1 + 0.15 (volume / capacity)^4)). Their extra delay is the alternate travel time minus the work-zone free-flow time.
- Every run uses the same seed, so each phase and the baseline meet the same arrivals.

### Metrics

- Average extra delay per vehicle (minutes) against the baseline.
- Worst queue length (metres) and the time it forms.
- Extra commuter-hours per day (total extra delay of all vehicles), counting the people per vehicle class.
- Vehicles diverted.

### Schema

- `sites`: id, name, photo (`bytea`), plan (`jsonb`), created and updated timestamps.
- `renders`: id, site id, phase id, prompt, status, video (`bytea`), created timestamp. A clip is never generated twice for the same phase unless the phase or its result changes.
- Results are not stored: the simulation is deterministic and recomputed in the browser.

### API

- Read a photo: photo in, partial road model out.
- Create and update a site: plan and photo in, site out.
- Get a site, list sites.
- Render a phase: site and phase in, render status out; the clip is served from its own endpoint.

### Platform

- Next.js 16 (the existing scaffold), App Router, route handlers for the API.
- Drizzle ORM with the Neon serverless driver; one `DATABASE_URL` for dev and prod.
- No auth. Anyone with the link can view and edit every site and trigger Gemini calls; accepted for the demo.
- Gemini for reading the photo and Gemini Omni 1.2 Flash for video (Veo 3.1 was shut down in the Gemini API on 22 October 2026), with model ids in environment variables with defaults. `GEMINI_API_KEY` in the environment.
- Deployed to Cloud Run in `asia-south1` as a standalone Next.js build in a Dockerfile, via `gcloud run deploy --source`.

### Build order

1. Simulation, results table and 2D view on the hardcoded University Chowk sample, fully offline.
2. Photo reader and the road form.
3. Saving and loading sites in Neon.
4. Omni render.
5. Cloud Run deploy.

If time runs out after step 1 or 2, the demo still stands.

## Testing Decisions

- A good test checks what the simulation reports for a given plan, never how it computes it internally.
- One seam: the `simulate` function. Tests use Vitest and small hand-written plans.
- Tests:
  - The same plan and seed give identical results.
  - Closing a lane never lowers delay or queue length compared with the baseline.
  - A diversion shrinks the work-zone queue and raises the alternate route's travel time.
- No tests for the UI, the database or the Gemini calls.
- No prior art: ada-twin's simulation package has no tests.

## Out of Scope

- Authentication, accounts and per-user sites.
- The crew of AI agents (marshal, site engineer, control room), the document reader with citation checking, the scenario writer, the change lab, Nano Banana phase drawings and the multilingual public advisory described in the README.
- Real road networks from maps, junctions and signals, and reading geometry from the photo's pixels.
- Uploaded traffic counts, multiple demand presets (weekend, festival, monsoon) and multi-day averaging.
- Work-zone speed limits, partial lane closures and phase duration in days.
- Conditional diversion rules ("if the queue passes 300 m").
- Delay-by-hour charts, replay at a chosen hour, and videos per hour or congestion level.
- Costs in rupees.
- Genie 4 interactive worlds (it cannot be told what the traffic should do).
- UI polish.

## Further Notes

- How to build it, in detail: [IMPLEMENTATION.md](IMPLEMENTATION.md).

- The world model is deliberately the second layer. The simulation is the source of truth for every number; the generated video only illustrates what the simulation measured. This keeps the numbers defensible in front of the traffic police while still showing the plan on the real road.
- Gemini Omni 1.2 Flash costs about $0.07 per second of 720p video (about $0.56 for an 8-second clip) or $0.023 per second at 360p, as of December 2026. With no auth, anyone can spend it; rendering only on a button press and reusing saved clips keeps that bounded.
- The README describes a larger plan for DetourSim. Trim it to match this spec after the build.
