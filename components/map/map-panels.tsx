"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { SiteMap } from "@/components/map/site-map";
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

const status = (text: string, error?: boolean) => (
  <p
    role="status"
    className={`max-w-[70ch] rounded-xl border px-3 py-2 text-sm ${error ? "border-danger/40 bg-white text-danger" : "border-sky bg-sky-soft"}`}
  >
    {text}
  </p>
);

/**
 * The site seen two ways: its photo, or the map. Street View takes the
 * photo's place once a Google Maps key is set; until then it is the site's
 * own photo (the sample's is credited on the photo step).
 */
export function PhotoOrMap({
  children,
  className = "h-[420px]",
}: {
  children: ReactNode;
  className?: string;
}) {
  const { photoUrl } = useEditor();
  const [view, setView] = useState<"map" | "photo">("map");
  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label="Show"
        className="flex w-fit rounded-full border border-ink bg-card p-1 shadow-hard-sm"
      >
        {(["photo", "map"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={view === option}
            onClick={() => setView(option)}
            className={`h-8! border-0! px-4! hover:transform-none! hover:shadow-none! ${view === option ? "bg-ink! text-paper!" : "bg-transparent! text-ink-soft!"}`}
          >
            {option === "photo" ? "Photo" : "Map"}
          </button>
        ))}
      </div>
      {view === "map" ? (
        children
      ) : photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- the site's own photo
        <img
          src={photoUrl}
          alt="The site"
          className={`w-full rounded-2xl border border-ink object-cover shadow-hard ${className}`}
        />
      ) : (
        <div
          className={`grid w-full place-items-center rounded-2xl border border-dashed border-rule bg-card text-sm text-ink-soft ${className}`}
        >
          No photo of this site yet: add one on the photo step.
        </div>
      )}
    </div>
  );
}

/**
 * Road step: find the site and click the two ends of the work zone. The
 * road's name, places, length and speed (and lanes, where OpenStreetMap has
 * them) fill the form, and detours are found for the routes step.
 */
export function MapPicker() {
  const { plan, update } = useEditor();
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
    setMessage({ text: "Searching OpenStreetMap…" });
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
              text: "Nothing found. Try another name, or zoom the map yourself.",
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
    setMessage({ text: "Reading the road and finding detours…" });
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
        text:
          `From OpenStreetMap: ${r.name || "an unnamed road"}, ${r.lengthKm} km from ${r.fromName || "A"} to ${r.toName || "B"}, ` +
          `${r.lanes ? `${r.lanes.ab} lanes towards B and ${r.lanes.ba} towards A` : "lanes unknown"}, about ${r.speedKph} km/h. ` +
          `${site.map.detours.length ? `${site.map.detours.length} detour${site.map.detours.length > 1 ? "s" : ""} found for the next step. ` : ""}` +
          site.notes.join(" "),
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
      setMessage({ text: "Now click where the work zone ends: point B." });
    } else {
      setB(at);
      void readSite(a, at);
    }
  };

  const showZone = saved && saved.a === a && saved.b === b;
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <input
          aria-label="Search for a place"
          className="w-80"
          value={query}
          placeholder="University Chowk, Pune"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" disabled={query.trim().length < 3}>
          Find on the map
        </button>
      </form>
      {places.length > 1 && (
        <ul className="flex flex-wrap gap-2">
          {places.map((place) => (
            <li key={place.at.join()}>
              <button
                type="button"
                className="btn-quiet"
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
      <p className="text-sm text-ink-soft">
        Click where the work zone starts (A), then where it ends (B). Traffic
        from A to B is the first direction.
      </p>
      <PhotoOrMap>
        <SiteMap
          label="Map: click the two ends of the work zone"
          onPick={onPick}
          focus={focus}
          fit={
            saved && !focus
              ? [...saved.path, ...saved.upstream.ab, ...saved.upstream.ba]
              : undefined
          }
          layers={{ zone: showZone ? saved.path : undefined, a, b }}
        />
      </PhotoOrMap>
      {message && status(message.text, message.error)}
      <p className="text-xs text-ink-soft">
        Map data © OpenStreetMap contributors. Roads from Overpass, routes from
        OSRM, places from Nominatim.
      </p>
    </div>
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
  const map = plan.road.map;
  if (!map) return null;
  const offered = map.detours.filter(
    (detour) => !plan.altRoutes.some((route) => sameDetour(detour, route)),
  );
  return (
    <div className="flex flex-col gap-3">
      <SiteMap
        label="Map of the work zone and its detours"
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
        className="h-[360px]"
      />
      {offered.length > 0 && (
        <ul className="flex flex-col gap-2">
          {offered.map((detour) => (
            <li
              key={`${detour.name}-${detour.lengthKm}`}
              className="flex flex-wrap items-center gap-3 text-sm"
            >
              <span
                className="inline-block h-1.5 w-6 rounded-full border-t-[3px] border-dashed border-line-blue"
                aria-hidden
              />
              <span className="font-semibold">{detour.name}</span>
              <span className="text-ink-soft">
                {detour.lengthKm} km in place of the work zone, about{" "}
                {detour.speedKph} km/h
              </span>
              <button
                type="button"
                className="btn-quiet"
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
                Add as an alternate route
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-soft">
        Dashed: found on the map. Solid: added. Lanes and the route&apos;s own
        traffic are guesses to check.
      </p>
    </div>
  );
}

/**
 * See-it step: the simulated queues drawn back along the real road from the
 * work zone, minute by minute, with the routes in use.
 */
export function QueueMap({
  phase,
  result,
}: {
  phase: Phase;
  result: RunResult;
}) {
  const { plan } = useEditor();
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

  return (
    <div className="flex flex-col gap-2">
      <PhotoOrMap>
        <SiteMap
          label="Map of the queues at the work zone"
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
      </PhotoOrMap>
      <div className="flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            if (!playing && minute >= to) setMinute(from);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : `Play ${clock(from)}–${clock(to)}`}
        </button>
        <input
          type="range"
          aria-label="Time of day"
          min={0}
          max={1439}
          value={minute}
          className="flex-1"
          onChange={(event) => {
            setPlaying(false);
            setMinute(Number(event.target.value));
          }}
        />
        <span className="w-12 font-semibold tabular-nums">{clock(minute)}</span>
      </div>
      <p className="text-sm text-ink-soft tabular-nums">
        {working ? "Work under way." : "No work at this hour; all lanes open."}{" "}
        {DIRECTIONS.map(
          (d) =>
            `${name(d)}: queue ${Math.round(queueM[d]).toLocaleString("en-IN")} m`,
        ).join(". ")}
        .
        {beyond.length > 0 &&
          " The queue runs on past the end of the road drawn here."}
      </p>
    </div>
  );
}
