<!-- prettier-ignore -->
<div align="center">
 
# DetourSim
 
**Rehearse the roadwork before you block the road.**
 
[![Build with Gemini: Pune Metro Edition](https://img.shields.io/badge/Build_with_Gemini-Pune_Metro_Edition-e8742c)](https://luma.com/p0js3216)
[![Gemini](https://img.shields.io/badge/Gemini-API-4285F4?logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Google ADK](https://img.shields.io/badge/Google-ADK-34A853)](https://google.github.io/adk-docs/)
[![Cloud Run](https://img.shields.io/badge/Deploy-Cloud_Run-4285F4?logo=googlecloud&logoColor=white)](https://cloud.google.com/run)
[![Theme: Urban Mobility](https://img.shields.io/badge/Theme-Urban_Mobility-2f8f83)](#)
 
[Overview](#overview) • [How it works](#how-it-works) • [Architecture](#architecture) • [Build plan](#build-plan) • [Sources](#sources)
 
![Today, diversions are tested live on commuters. With DetourSim, contractor and traffic police test the phases first.](story.png)
 
</div>
 
DetourSim is a digital twin of a road construction work zone. Contractors and traffic police describe their construction phases and diversions, run them against realistic, time-varying traffic, and see which plan keeps the city moving before a single barricade goes up.
 
> [!NOTE]
> This repository holds the idea, architecture and design notes for our entry to **Build with Gemini: Pune Metro Edition** (GDG Pune). Under the event rules, the prototype is built on the train on **5 December 2026**. Until then there is no application code here.
 
## Overview
 
Metro, flyover and road-widening work closes lanes for months. Contractors write a work-zone traffic management plan ([IRC:SP:55](https://law.resource.org/pub/in/bis/irc/irc.gov.in.sp.055.2014.pdf)) with phases and diversions based on fixed traffic counts. Real traffic changes by hour, day and season, so the plan ends up being tested live on commuters.
 
Pune has seen this. During construction of the Hinjewadi–Shivajinagar Metro, diversions at University Chowk were revised again and again while jams persisted, and in October 2026 the Swargate–Katraj metro work again brought diversions "on a trial basis".
 
**Who it's for**
 
- **Contractors** who plan phases, work windows and resources.
- **Traffic police** who approve diversion plans and decide where marshals are needed.
 
## How it works
 
| Step | What happens | Gemini capability |
| --- | --- | --- |
| **Twin** | Gemini drafts the road network (lanes, junctions, alternate routes) from a description or a map screenshot, and reads the phasing plan, traffic counts and police circulars, including PDFs, photos and Marathi text. Each figure cites a page and passage, and code checks every citation against the document. | Multimodality, long context |
| **Scenario** | Conditions in plain words, like "monsoon Monday" or "Ganeshotsav week", become a structured scenario the simulation runs. | Structured output |
| **Crew** | Gemini agents built with Google ADK play a traffic marshal, a site engineer and a control-room officer. Each picks from the options the simulation offers: hold a signal, open a diversion, pause work or shift the work window. | Function calling |
| **Results** | A seeded traffic simulation runs every plan over many simulated days, the same days for each, and compares the crew with fixed rules. Gemini proposes changes, each is re-run on a copy of the twin, and only tested changes can be applied. | Reasoning |
 
DetourSim then explains where queues form and why, draws each phase's barricades onto a site photo with Nano Banana, and writes a public advisory in English, Marathi and Hindi.
 
## Architecture
 
```mermaid
flowchart LR
  inputs["Inputs<br/>description, map, phasing plan,<br/>traffic counts, circulars, photos"]
  subgraph twin[Twin]
    drafter["Network drafter"]
    reader["Document reader"]
    check["Citation check<br/>(code, no model)"]
    reader --> check
  end
  scenario["Scenario writer"]
  subgraph run[Simulation + crew]
    sim["Seeded traffic simulation"]
    crew["ADK agents<br/>marshal, engineer, control room"]
    crew <-->|choose_option| sim
  end
  results["Results<br/>delay, queue length,<br/>commuter-hours, cost"]
  lab["Change lab<br/>re-run on a copy"]
  outputs["Outputs<br/>explanations, phase drawings,<br/>advisory EN / MR / HI"]
 
  inputs --> twin --> run
  scenario --> run
  run --> results --> outputs
  results --> lab --> run
```
 
 
Key design choices:
 
- **Agents only pick real moves.** The simulation pauses at each decision and offers numbered options; an agent commits with `choose_option(option, reason)`, so every choice is valid and carries a one-line reason.
- **Fair comparison.** Arrivals are random but seeded, so every plan and the fixed-rules baseline run on the same simulated days.
- **Checked citations.** A figure read from a document must quote a passage that plain text matching finds on the cited page.
- **Works offline on the train.** The simulation runs in the browser, and an agent that does not answer falls back to the fixed rule, so a run never stalls.
 
 
## Build plan
 
What we build on 5 December, during the two-hour ride from Civil Court to Maan and back:
 
1. A road network for one demo corridor: University Chowk, starting from the one-way loop on Pashan, Baner and Abhimanshree Society roads used during the flyover and metro work.
2. The document reader with citation checking.
3. The browser-side simulation and two crew agents.
4. Results and the change lab, then deployment to Cloud Run.
 
Phase drawings with Nano Banana and the multilingual advisory come after the core works.
 
**Planned stack:** Gemini via Google AI Studio, Google ADK, Nano Banana, TypeScript, React, Vite, one container on Google Cloud Run.
 
 
## Sources
 
- [IRC:SP:55-2014, Guidelines on Traffic Management in Work Zones](https://law.resource.org/pub/in/bis/irc/irc.gov.in.sp.055.2014.pdf), Indian Roads Congress
- [Maha Metro's phase-wise traffic diversion plan for PCMC](https://www.punemetrorail.org/download/PR-21-JUL-2017.pdf), Pune Metro, 2017
- [Trial diversions at Katraj Chowk for metro construction](https://www.thebridgechronicle.com/pune/pune-katraj-chowk-traffic-diversions-metro-construction-agn97), The Bridge Chronicle, October 2026
- [University Chowk traffic remains a nightmare](https://www.freepressjournal.in/amp/pune/pune-university-chowk-traffic-remains-a-nightmare-same-story-every-day-photos), Free Press Journal
- [Two-way traffic restored on Baner, Pashan and Abhimanshree Society roads](https://www.thebridgechronicle.com/amp/story/pune/pune-traffic-update-two-way-traffic-restored-baner-pashan-abhimanshree-roads-agn97), The Bridge Chronicle, March 2026
 
---
