/**
 * The editor's pages, in order. Each is its own URL under /sites/[id]/,
 * where id is "new", "sample" or a saved site's uuid.
 */
export const STEPS = [
  {
    slug: "photo",
    title: "Photo of the site",
    hint: "Gemini reads the lanes from it. Traffic moving away from the camera is A → B.",
  },
  { slug: "road", title: "Road at the work zone", hint: "The road the work closes lanes on." },
  {
    slug: "routes",
    title: "Alternate routes",
    hint: "Where diverted traffic can go. Each route carries its own traffic too, which diversions slow down.",
  },
  { slug: "traffic", title: "Traffic", hint: "A typical weekday, peaking at 09:00–10:00 and 18:00–19:00." },
  {
    slug: "phases",
    title: "Construction phases",
    hint: "Each phase closes lanes during its work hours. Diversions send some traffic down an alternate route.",
  },
  {
    slug: "results",
    title: "Results of a weekday",
    hint: "Every phase runs against the same day of traffic with no construction, vehicle by vehicle.",
  },
  {
    slug: "video",
    title: "Simulation",
    hint: "The simulated weekday on the real road, with its results and Gemini's suggestions to try. Below, videos of the plans side by side.",
  },
  {
    slug: "notice",
    title: "Traffic notice",
    hint: "A draft notice for the traffic police and the public, in Marathi and English, from the plan and what the simulation found. Print it or save it as a PDF.",
  },
] as const;

export type StepSlug = (typeof STEPS)[number]["slug"];

export const isStep = (value: string): value is StepSlug => STEPS.some((step) => step.slug === value);

export const stepIndex = (slug: StepSlug) => STEPS.findIndex((step) => step.slug === slug);

export const stepHref = (siteKey: string, slug: StepSlug) => `/sites/${siteKey}/${slug}`;

/** The step whose form holds the field a plan validation issue points at. */
export function stepForIssuePath(path: PropertyKey[]): StepSlug {
  switch (path[0]) {
    case "road":
      return "road";
    case "altRoutes":
      return "routes";
    case "demand":
      return "traffic";
    default:
      return "phases";
  }
}
