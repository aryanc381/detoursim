"use client";

import { useMemo, useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { SiteMap } from "@/components/map/site-map";
import { useT } from "@/lib/i18n/client";
import { type Values, translate } from "@/lib/i18n/languages";
import { sampleName } from "@/lib/i18n/sample-names";
import { DIRECTIONS, type Direction, type Phase, type Plan, type VehicleClass, type WorkHours } from "@/lib/plan";
import type { RunResult } from "@/lib/sim/simulate";

/** What /api/notice answers. */
interface NoticeText {
  marathi: { headline: string; message: string; advice: string[] };
  english: { headline: string; message: string; advice: string[] };
}

type NoticeLanguage = "mr" | "en";

const CLASS_NAMES: Record<VehicleClass, string> = {
  twoWheeler: "Two-wheelers",
  car: "Cars",
  bus: "Buses",
  truck: "Trucks",
};

const clock = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

/** The notice's facts, each in Marathi and English, from the plan and its run. */
function facts(plan: Plan, phase: Phase, result: RunResult) {
  const row = (label: string, value: (l: NoticeLanguage, say: (text: string, values?: Values) => string) => string) => ({
    label: { mr: translate("mr", label), en: label },
    value: {
      mr: value("mr", (text, values) => translate("mr", text, values)),
      en: value("en", (text, values) => translate("en", text, values)),
    },
  });
  const name = (text: string, l: NoticeLanguage) => sampleName(text, l);
  const towards = (d: Direction, l: NoticeLanguage) => name(d === "ab" ? plan.road.toName : plan.road.fromName, l);
  const hours = (h: WorkHours, say: (text: string, values?: Values) => string) =>
    h.start === 0 && h.end === 24 ? say("All day") : say("{start} to {end}", { start: clock(h.start), end: clock(h.end) });

  return [
    row("Road", (l) => name(plan.road.name, l)),
    row("Stretch", (l, say) =>
      say("{from} to {to}, {km} km", { from: name(plan.road.fromName, l), to: name(plan.road.toName, l), km: plan.road.lengthKm }),
    ),
    row("Work hours", (_, say) => hours(phase.hours, say)),
    row("Lanes closed", (l, say) => {
      const closed = DIRECTIONS.filter((d) => phase.closedLanes[d] > 0).map((d) =>
        say("{n} of {lanes} lanes towards {place}", {
          n: phase.closedLanes[d],
          lanes: plan.road.lanes[d],
          place: towards(d, l),
        }),
      );
      return closed.length ? closed.join("; ") : say("None");
    }),
    row("Diversions", (l, say) => {
      const rules = phase.diversions.map((rule) => {
        const vehicles = rule.classes.map((c) => say(CLASS_NAMES[c])).join(", ");
        const route = plan.altRoutes.find((r) => r.id === rule.altRouteId);
        return say("{vehicles} going towards {place}: via {route}, {hours}", {
          vehicles: rule.share >= 0.995 ? vehicles : say("{share}% of {vehicles}", { share: Math.round(rule.share * 100), vehicles }),
          place: rule.directions.map((d) => towards(d, l)).join(" / "),
          route: route ? name(route.name, l) : "?",
          hours: hours(rule.hours, say),
        });
      });
      return rules.length ? rules.join("; ") : say("None");
    }),
    row("Expected effect", (_, say) =>
      result.worstQueueM < 1
        ? say("Little or no delay expected.")
        : say("About {min} min extra per vehicle; longest queue about {m} m around {time}.", {
            min: result.avgExtraDelayMin.toFixed(1),
            m: Math.round(result.worstQueueM / 10) * 10,
            time: result.worstQueueAt,
          }),
    ),
  ];
}

/**
 * A draft diversion notice, in Marathi and English, as Pune's notices are:
 * the facts from the plan and the simulation, a map, and a message to the
 * public that Gemini writes. Dates, number and signature are left to fill.
 */
export function Notice() {
  const { plan, outcome } = useEditor();
  const t = useT();
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const [text, setText] = useState<NoticeText | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The map prints as a picture of itself: a live map is cropped on paper.
  const [mapImage, setMapImage] = useState("");

  const phase = plan.phases.find((p) => p.id === phaseId) ?? plan.phases[0];
  const run = outcome?.comparison?.phases.find((p) => p.phaseId === phase?.id);
  const result = run?.withDiversions ?? run?.withoutDiversions;
  const rows = useMemo(() => (phase && result ? facts(plan, phase, result) : []), [plan, phase, result]);
  if (!phase || !result) return null;

  const write = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/notice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facts: Object.fromEntries(rows.map((r) => [r.label.en, { english: r.value.en, marathi: r.value.mr }])),
        }),
      });
      const body = (await response.json()) as { text?: NoticeText; error?: string };
      if (!response.ok || !body.text) throw new Error(body.error ?? `HTTP ${response.status}`);
      setText(body.text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const map = plan.road.map;
  const used = new Set(phase.diversions.map((rule) => rule.altRouteId));
  const blank = "min-w-0 flex-1 rounded-none! border-0! border-b! border-ink! bg-transparent! px-1! h-7! print:border-b";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <select aria-label={t("Phase on the notice")} value={phase.id} onChange={(event) => { setPhaseId(event.target.value); setText(null); }}>
          {plan.phases.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn-ink" onClick={write} disabled={busy}>
          {busy ? t("Gemini is writing the notice…") : text ? t("Write again") : t("Write the public message with Gemini")}
        </button>
        <button type="button" className="btn-pink ml-auto" onClick={() => window.print()}>
          {t("Print or save as PDF")}
        </button>
        {error && <p className="w-full text-sm text-danger">{error}</p>}
        <p className="w-full max-w-[70ch] text-sm text-ink-soft">
          {t("Click any text on the notice to change it before printing.")}
        </p>
      </div>

      <article
        lang="mr"
        className="notice mx-auto flex w-full max-w-[calc(182mm+5rem)] flex-col gap-5 border border-ink bg-white p-6 text-ink shadow-hard sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none"
      >
        <header className="flex flex-wrap items-start gap-6 border-b-[6px] border-metro-pink pb-4">
          <div>
            <p className="font-display text-4xl leading-none">वाहतूक अधिसूचना</p>
            <p lang="en" className="mt-1 font-display text-2xl leading-none text-ink-soft">Traffic Notice</p>
          </div>
          <div className="ml-auto flex w-72 flex-col gap-2 text-sm">
            <label className="flex items-end gap-2">
              <span className="shrink-0">क्र. / Ref. no.</span>
              <input className={blank} aria-label="Ref. no." />
            </label>
            <label className="flex items-end gap-2">
              <span className="shrink-0">दिनांक / Dates</span>
              <input className={blank} aria-label="Dates" />
            </label>
          </div>
        </header>

        <div className="flex flex-col gap-1" contentEditable suppressContentEditableWarning>
          <h2 className="font-display text-2xl leading-snug">
            {text?.marathi.headline ?? `${sampleName(plan.road.name, "mr")}: ${translate("mr", "work and traffic changes")}`}
          </h2>
          <p lang="en" className="font-display text-xl leading-snug text-ink-soft">
            {text?.english.headline ?? `${sampleName(plan.road.name, "en")}: work and traffic changes`}
          </p>
        </div>

        <table className="w-full border-collapse text-sm">
          <tbody contentEditable suppressContentEditableWarning>
            {rows.map((row) => (
              <tr key={row.label.en} className="border-t border-rule align-top">
                <th scope="row" className="w-32 py-2 pr-3 text-left font-semibold">
                  {row.label.mr}
                  <span lang="en" className="block font-normal text-ink-soft">
                    {row.label.en}
                  </span>
                </th>
                <td className="py-2 pr-4">{row.value.mr}</td>
                <td lang="en" className="py-2">
                  {row.value.en}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {map && mapImage && (
          // eslint-disable-next-line @next/next/no-img-element -- a picture of the map above
          <img src={mapImage} alt="" className="hidden h-[250px] w-full border border-ink object-cover print:block" />
        )}
        {map && (
          <SiteMap
            printable
            onSnapshot={setMapImage}
            label={t("Map of the work zone and its detours")}
            className="h-[250px] rounded-none! shadow-none! print:hidden"
            fit={[
              ...map.path,
              ...map.upstream.ab,
              ...map.upstream.ba,
              ...plan.altRoutes.filter((r) => r.path && used.has(r.id)).flatMap((r) => r.path!),
            ]}
            layers={{
              zone: map.path,
              a: map.a,
              b: map.b,
              routes: plan.altRoutes.filter((r) => r.path && used.has(r.id)).map((r) => ({ path: r.path!, added: true })),
            }}
          />
        )}

        <div className="grid gap-6 sm:grid-cols-2 print:grid-cols-2" contentEditable suppressContentEditableWarning>
          {(["marathi", "english"] as const).map((language) => (
            <div key={language} lang={language === "marathi" ? "mr" : "en"} className="flex flex-col gap-2 text-sm leading-relaxed">
              {text ? (
                <>
                  <p>{text[language].message}</p>
                  <ul className="list-disc pl-5">
                    {text[language].advice.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-ink-soft print:hidden">
                  {language === "marathi"
                    ? translate("mr", "The message to the public goes here.")
                    : "The message to the public goes here."}
                </p>
              )}
            </div>
          ))}
        </div>

        <footer className="mt-4 flex flex-col gap-6">
          <div className="grid gap-8 text-sm sm:grid-cols-2 print:grid-cols-2">
            <label className="flex items-end gap-2">
              <span className="shrink-0">जारी करणारे / Issued by</span>
              <input className={blank} aria-label="Issued by" />
            </label>
            <label className="flex items-end gap-2">
              <span className="shrink-0">स्वाक्षरी / Signature</span>
              <input className={blank} aria-label="Signature" />
            </label>
          </div>
          <p className="text-xs text-ink-soft">
            {translate("mr", "Draft prepared with DetourSim from a simulation. Not an order until signed and issued by the authority.")}
            <span lang="en" className="block">
              Draft prepared with DetourSim from a simulation. Not an order until signed and issued by the authority.
            </span>
          </p>
        </footer>
      </article>
    </div>
  );
}
