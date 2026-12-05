"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { SiteMap } from "@/components/map/site-map";
import { useT } from "@/lib/i18n/client";
import { type LatLng, pathLength, slicePath } from "@/lib/geo/geometry";
import {
  DIRECTIONS,
  type MapDetour,
  type Phase,
  type RoadMap,
  coversHour,
} from "@/lib/plan";
import type { RunResult } from "@/lib/sim/simulate";

/** What /api/geo/site answers; mirrors SiteFromMap on the server. */
interface SiteFromMap {
  road: {
    name: string;
    fromName: string;
    toName: string;
    lengthKm: number;
    speedKph: number;
    lanes?: { ab: number; ba: number };
    oneWay: boolean;
  };
  map: RoadMap;
  notes: string[];
}

interface Place {
  name: string;
  detail: string;
  at: LatLng;
}

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

const newId = () => Math.random().toString(36).slice(2, 10);

/** Floating panels over the stage, as in AdaTwin. */
const glass =
  "pointer-events-auto rounded-2xl border border-ink bg-card/90 shadow-hard-sm backdrop-blur-md";
const darkGlass =
  "pointer-events-auto rounded-2xl border border-white/15 bg-ink/85 text-paper backdrop-blur-md";

const status = (text: string, error?: boolean) => (
  <p
    role="status"
    className={`rounded-xl border px-3 py-2 text-sm ${error ? "border-danger/40 bg-white text-danger" : "border-sky bg-sky-soft"}`}
  >
    {text}
  </p>
);

/**
 * The site, edge to edge and the height of the screen: its map, or its
 * photo (Street View takes the photo's place once a Google Maps key is set).
 * Panels float over it; "Full screen" covers the page header too.
 */
export function Stage({
  map,
  topRight,
  left,
  bottom,
}: {
  map: ReactNode;
  topRight?: ReactNode;
  left?: ReactNode;
  bottom?: ReactNode;
}) {
  const { photoUrl } = useEditor();
  const t = useT();
  const [view, setView] = useState<"map" | "photo">("map");
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const pill = (pressed: boolean) =>
    `h-8! border-0! px-4! hover:transform-none! hover:shadow-none! ${pressed ? "bg-ink! text-paper!" : "bg-transparent! text-ink-soft!"}`;

  return (
    <div
      className={
        full
          ? "fixed inset-0 z-50 overflow-hidden bg-ink"
          : "relative my-2 ml-[calc(50%-50vw)] h-[calc(100dvh-4rem)] min-h-[520px] w-screen overflow-hidden border-y border-ink bg-ink"
      }
    >
      <div className="absolute inset-0">
        {view === "map" ? (
          map
        ) : photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the site's own photo
          <img src={photoUrl} alt={t("The site")} className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-sm text-paper/70">
            {t("No photo of this site yet: add one on the photo step.")}
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label={t("Show")}
            className="pointer-events-auto flex rounded-full border border-ink bg-card p-1 shadow-hard-sm"
          >
            {(["photo", "map"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={pill(view === option)}
              >
                {option === "photo" ? t("Photo") : t("Map")}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setFull(!full)}
            className="btn-quiet pointer-events-auto bg-card! shadow-hard-sm"
            title={full ? "Esc" : undefined}
          >
            {full ? t("Exit full screen") : t("Full screen")}
          </button>
        </div>
        {topRight && view === "map" && <div className="flex w-[min(26rem,100%)] flex-col gap-2">{topRight}</div>}
      </div>

      {left && (
        <div className="pointer-events-none absolute top-20 bottom-4 left-3 flex w-[min(23rem,calc(100%-1.5rem))] flex-col sm:left-4">
          <div className={`${glass} max-h-full overflow-y-auto p-4`}>{left}</div>
        </div>
      )}

      {bottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 p-3 pr-14 sm:p-4 sm:pr-16">
          {bottom}
        </div>
      )}
    </div>
  );
}

const mapFill = "h-full rounded-none! border-0! shadow-none!";

/**
 * Road step: find the site and click the two ends of the work zone. The
 * road's name, places, length and speed (and lanes, where OpenStreetMap has
 * them) fill the form, and detours are found for the routes step.
 */
export function MapPicker({ panel }: { panel?: ReactNode }) {
  const { plan, update } = useEditor();
  const t = useT();
  const saved = plan.road.map;
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [focus, setFocus] = useState<
    { at: LatLng; zoom: number } | undefined
  >();
  const [a, setA] = useState<LatLng | undefined>(saved?.a);
  const [b, setB] = useState<LatLng | undefined>(saved?.b);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);

  const search = async () => {
    if (query.trim().length < 3) return;
    setMessage({ text: t("Searching OpenStreetMap…") });
    try {
      const response = await fetch(
        `/api/geo/search?q=${encodeURIComponent(query.trim())}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setPlaces(body.places);
      setMessage(
        body.places.length
          ? null
          : {
              text: t("Nothing found. Try another name, or zoom the map yourself."),
            },
      );
      if (body.places[0]) setFocus({ at: body.places[0].at, zoom: 16 });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : String(error),
        error: true,
      });
    }
  };

  const readSite = async (from: LatLng, to: LatLng) => {
    setBusy(true);
    setMessage({ text: t("Reading the road and finding detours…") });
    try {
      const response = await fetch("/api/geo/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ a: from, b: to }),
      });
      const site = (await response.json()) as SiteFromMap & { error?: string };
      if (!response.ok)
        throw new Error(site.error ?? `HTTP ${response.status}`);
      update((d) => {
        if (site.road.name) d.road.name = site.road.name;
        if (site.road.fromName) d.road.fromName = site.road.fromName;
        if (site.road.toName) d.road.toName = site.road.toName;
        d.road.lengthKm = site.road.lengthKm;
        d.road.speedKph = site.road.speedKph;
        if (site.road.lanes) d.road.lanes = site.road.lanes;
        if (site.road.oneWay) d.demand.peakVph.ba = 0;
        for (const phase of d.phases) {
          phase.closedLanes.ab = Math.min(
            phase.closedLanes.ab,
            d.road.lanes.ab - 1,
          );
          phase.closedLanes.ba = Math.min(
            phase.closedLanes.ba,
            d.road.lanes.ba - 1,
          );
        }
        d.road.map = site.map;
      });
      setA(site.map.a);
      setB(site.map.b);
      const r = site.road;
      setMessage({
        text: [
          t("From OpenStreetMap: {road}, {km} km from {from} to {to}, {lanes}, about {speed} km/h.", {
            road: r.name || t("an unnamed road"),
            km: r.lengthKm,
            from: r.fromName || "A",
            to: r.toName || "B",
            lanes: r.lanes
              ? t("{ab} lanes towards B and {ba} towards A", { ab: r.lanes.ab, ba: r.lanes.ba })
              : t("lanes unknown"),
            speed: r.speedKph,
          }),
          site.map.detours.length
            ? t("{count} detour(s) found for the next step.", { count: site.map.detours.length })
            : "",
          ...site.notes.map((note) => t(note)),
        ]
          .filter(Boolean)
          .join(" "),
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : String(error),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const onPick = (at: LatLng) => {
    if (busy) return;
    if (!a || b) {
      setA(at);
      setB(undefined);
      setMessage({ text: t("Now click where the work zone ends: point B.") });
    } else {
      setB(at);
      void readSite(a, at);
    }
  };

  const showZone = saved && saved.a === a && saved.b === b;
  return (
    <Stage
      left={panel}
      map={
        <SiteMap
          label={t("Map: click the two ends of the work zone")}
          className={mapFill}
          onPick={onPick}
          focus={focus}
          fit={
            saved && !focus
              ? [...saved.path, ...saved.upstream.ab, ...saved.upstream.ba]
              : undefined
          }
          layers={{ zone: showZone ? saved.path : undefined, a, b }}
        />
      }
      topRight={
        <>
          <form
            className={`${glass} flex flex-col gap-2 p-3`}
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <div className="flex gap-2">
              <input
                aria-label={t("Search for a place")}
                className="min-w-0 flex-1"
                value={query}
                placeholder={t("University Chowk, Pune")}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button type="submit" disabled={query.trim().length < 3}>
                {t("Find")}
              </button>
            </div>
            <p className="text-sm text-ink-soft">
              {t("Click where the work zone starts (A), then where it ends (B). Traffic from A to B is the first direction.")}
            </p>
            {places.length > 1 && (
              <ul className="flex flex-col gap-1">
                {places.map((place) => (
                  <li key={place.at.join()}>
                    <button
                      type="button"
                      className="h-auto! w-full justify-start border-0! bg-transparent! px-1! py-1! text-left text-sm shadow-none! hover:transform-none! hover:underline"
                      onClick={() => setFocus({ at: place.at, zoom: 16 })}
                    >
                      {place.name}
                      {place.detail && (
                        <span className="font-normal text-ink-soft">
                          , {place.detail}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {message && status(message.text, message.error)}
            <p className="text-xs text-ink-soft">
              {t("Map data © OpenStreetMap contributors. Roads from Overpass, routes from OSRM, places from Nominatim.")}
            </p>
          </form>
        </>
      }
    />
  );
}

const sameDetour = (
  detour: MapDetour,
  route: { name: string; lengthKm: number },
) =>
  detour.name === route.name &&
  Math.abs(detour.lengthKm - route.lengthKm) < 0.05;

/** Routes step: the detours found on the map, to add as alternate routes. */
export function MapDetours() {
  const { plan, update } = useEditor();
  const t = useT();
  const map = plan.road.map;
  if (!map) return null;
  const offered = map.detours.filter(
    (detour) => !plan.altRoutes.some((route) => sameDetour(detour, route)),
  );
  return (
    <Stage
      map={
        <SiteMap
          label={t("Map of the work zone and its detours")}
          className={mapFill}
          fit={[...map.path, ...map.detours.flatMap((d) => d.path)]}
          layers={{
            zone: map.path,
            a: map.a,
            b: map.b,
            routes: [
              ...offered.map((d) => ({ path: d.path, added: false })),
              ...plan.altRoutes
                .filter((r) => r.path)
                .map((r) => ({ path: r.path!, added: true })),
            ],
          }}
        />
      }
      bottom={
        <div className={`${glass} flex max-w-xl flex-col gap-3 p-4`}>
          <p className="font-display text-lg leading-tight">
            {offered.length
              ? t("{count} detour(s) found around the work zone", { count: offered.length })
              : t("Detours on the map")}
          </p>
          {offered.length > 0 && (
            <ul className="flex flex-col gap-2">
              {offered.map((detour) => (
                <li
                  key={`${detour.name}-${detour.lengthKm}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
                >
                  <span
                    className="inline-block h-1.5 w-6 rounded-full border-t-[3px] border-dashed border-line-blue"
                    aria-hidden
                  />
                  <span className="font-semibold">{detour.name}</span>
                  <span className="text-ink-soft">
                    {t("{km} km, about {speed} km/h", { km: detour.lengthKm, speed: detour.speedKph })}
                  </span>
                  <button
                    type="button"
                    className="btn-quiet ml-auto"
                    disabled={plan.altRoutes.length >= 2}
                    onClick={() =>
                      update(
                        (d) =>
                          void d.altRoutes.push({
                            id: newId(),
                            name: detour.name,
                            lengthKm: detour.lengthKm,
                            lanes: 2,
                            speedKph: detour.speedKph,
                            backgroundPeakVph: 1200,
                            path: detour.path,
                          }),
                      )
                    }
                  >
                    {t("Add as an alternate route")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-soft">
            {t("Dashed: found on the map. Solid: already added. Lanes and the route's own traffic are guesses to check.")}
          </p>
        </div>
      }
    />
  );
}

/**
 * See-it step: the simulated queues drawn back along the real road from the
 * work zone, minute by minute, with the routes in use.
 */
export function QueueMap({
  phase,
  result,
  bare = false,
}: {
  phase: Phase;
  result: RunResult;
  /** Just the map and its clock, to fill a panel: no stage, photo or full screen. */
  bare?: boolean;
}) {
  const { plan } = useEditor();
  const t = useT();
  const map = plan.road.map;
  const [minute, setMinute] = useState(result.peakHour * 60);
  const [playing, setPlaying] = useState(false);
  const from = Math.max(0, (result.peakHour - 1) * 60);
  const to = Math.min(1439, (result.peakHour + 2) * 60);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setMinute((m) => {
        if (m >= to) {
          setPlaying(false);
          return m;
        }
        return m + 2;
      });
    }, 50);
    return () => clearInterval(timer);
  }, [playing, to]);

  const queueM = {
    ab: result.queueByMinute.ab[minute] ?? 0,
    ba: result.queueByMinute.ba[minute] ?? 0,
  };
  const queues = useMemo(
    () =>
      map ? DIRECTIONS.map((d) => slicePath(map.upstream[d], queueM[d])) : [],
    [map, queueM.ab, queueM.ba], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const fit = useMemo(
    () => (map ? [...map.path, ...map.upstream.ab, ...map.upstream.ba] : []),
    [map],
  );
  if (!map) return null;

  const working = coversHour(phase.hours, Math.floor(minute / 60));
  const usedRoutes = new Set(phase.diversions.map((rule) => rule.altRouteId));
  const beyond = DIRECTIONS.filter(
    (d) => queueM[d] > pathLength(map.upstream[d]) + 20,
  );
  const name = (d: "ab" | "ba") =>
    d === "ab"
      ? `${plan.road.fromName} → ${plan.road.toName}`
      : `${plan.road.toName} → ${plan.road.fromName}`;

  const mapView = (
        <SiteMap
          label={t("Map of the queues at the work zone")}
          className={mapFill}
          fit={fit}
          layers={{
            zone: map.path,
            zoneActive: working,
            a: map.a,
            b: map.b,
            queues,
            routes: plan.altRoutes
              .filter(
                (r) => r.path && usedRoutes.has(r.id) && result.diverted > 0,
              )
              .map((r) => ({ path: r.path!, added: true })),
          }}
        />
  );
  const clockBar = (
        <div className={`${darkGlass} flex w-full max-w-3xl flex-col gap-3 p-4`}>
          <div className="flex items-baseline gap-3">
            <span className="font-display text-4xl leading-none tabular-nums">
              {clock(minute)}
            </span>
            <span className="text-sm text-paper/75">
              {working ? t("Work under way") : t("No work at this hour; all lanes open")}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn-pink shrink-0"
              onClick={() => {
                if (!playing && minute >= to) setMinute(from);
                setPlaying(!playing);
              }}
            >
              {playing ? t("Pause") : t("Play {from}–{to}", { from: clock(from), to: clock(to) })}
            </button>
            <input
              type="range"
              aria-label={t("Time of day")}
              min={0}
              max={1439}
              value={minute}
              className="flex-1 accent-metro-pink"
              onChange={(event) => {
                setPlaying(false);
                setMinute(Number(event.target.value));
              }}
            />
          </div>
          <dl className="grid gap-x-6 gap-y-1 text-sm tabular-nums sm:grid-cols-2">
            {DIRECTIONS.map((d) => (
              <div key={d} className="flex items-baseline justify-between gap-3">
                <dt className="text-paper/75">{name(d)}</dt>
                <dd className="text-lg font-semibold">
                  {Math.round(queueM[d]).toLocaleString("en-IN")} m
                </dd>
              </div>
            ))}
          </dl>
          {beyond.length > 0 && (
            <p className="text-xs text-paper/70">
              {t("The queue runs on past the end of the road drawn here.")}
            </p>
          )}
        </div>
  );

  if (bare) {
    return (
      <div className="relative size-full overflow-hidden bg-ink">
        <div className="absolute inset-0">{mapView}</div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 p-3 pr-14 sm:p-4 sm:pr-16">
          {clockBar}
        </div>
      </div>
    );
  }
  return <Stage map={mapView} bottom={clockBar} />;
}
