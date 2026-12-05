"use client";

import { type GeoJSONSource, LngLatBounds, Map as MapLibreMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { LatLng } from "@/lib/geo/geometry";

/**
 * A map of one site, on OpenFreeMap's free OpenStreetMap tiles (no key):
 * the work zone in metro pink, routes in line blue (dashed while only
 * offered), queues in deep pink, and the zone's ends as A and B.
 */

const STYLE = "https://tiles.openfreemap.org/styles/positron";

// The bundler does not ship MapLibre's worker, so it is served from public/
// (copied from node_modules/maplibre-gl/dist by `pnpm maplibre-worker`).
if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
const PUNE: [number, number] = [73.8567, 18.5204];

export interface MapRoute {
  path: LatLng[];
  /** Offered routes are dashed until added to the plan. */
  added: boolean;
}

export interface MapLayers {
  zone?: LatLng[];
  /** False when no work is under way at the moment shown: the zone fades. */
  zoneActive?: boolean;
  routes?: MapRoute[];
  queues?: LatLng[][];
  a?: LatLng;
  b?: LatLng;
}

const line = (path: LatLng[], properties: Record<string, unknown> = {}) => ({
  type: "Feature" as const,
  properties,
  geometry: { type: "LineString" as const, coordinates: path.map(([lat, lng]) => [lng, lat]) },
});
interface FeatureCollection {
  type: "FeatureCollection";
  features: object[];
}
const collection = (features: object[]): FeatureCollection => ({ type: "FeatureCollection", features });

export function SiteMap({
  layers,
  onPick,
  fit,
  focus,
  className = "h-[420px]",
  label,
  printable = false,
  onSnapshot,
}: {
  layers: MapLayers;
  /** Set to let a click on the map pick a point. */
  onPick?: (at: LatLng) => void;
  /** Points to frame; the map refits whenever this list changes. */
  fit?: LatLng[];
  /** A place to fly to, e.g. a search result. */
  focus?: { at: LatLng; zoom: number };
  className?: string;
  label: string;
  /** Keep the drawn pixels, so the map shows up when the page is printed. */
  printable?: boolean;
  /** With printable: the drawn map as an image, each time it settles. */
  onSnapshot?: (dataUrl: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const pick = useRef(onPick);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  useEffect(() => {
    if (!container.current) return;
    const instance = new MapLibreMap({
      container: container.current,
      style: STYLE,
      center: PUNE,
      zoom: 12,
      attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: printable },
    });
    instance.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    instance.on("load", () => {
      for (const id of ["routes", "zone", "queues", "ends"]) {
        instance.addSource(id, { type: "geojson", data: collection([]) });
      }
      instance.addLayer({
        id: "routes",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#2d5be3", "line-width": ["case", ["get", "added"], 5, 4], "line-opacity": ["case", ["get", "added"], 0.9, 0.65], "line-dasharray": ["case", ["get", "added"], ["literal", [1, 0]], ["literal", [1.5, 1.5]]] },
      });
      instance.addLayer({
        id: "zone-casing",
        type: "line",
        source: "zone",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#141b3c", "line-width": 11, "line-opacity": ["case", ["get", "active"], 1, 0.35] },
      });
      instance.addLayer({
        id: "zone",
        type: "line",
        source: "zone",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ff9cc6", "line-width": 7, "line-opacity": ["case", ["get", "active"], 1, 0.45] },
      });
      instance.addLayer({
        id: "queues",
        type: "line",
        source: "queues",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#d81b72", "line-width": 8, "line-opacity": 0.9 },
      });
      instance.addLayer({
        id: "ends",
        type: "circle",
        source: "ends",
        paint: { "circle-radius": 11, "circle-color": "#ffffff", "circle-stroke-color": "#141b3c", "circle-stroke-width": 3 },
      });
      instance.addLayer({
        id: "ends-label",
        type: "symbol",
        source: "ends",
        layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true },
        paint: { "text-color": "#141b3c" },
      });
      setReady(true);
    });
    instance.on("click", (event: { lngLat: { lat: number; lng: number } }) =>
      pick.current?.([event.lngLat.lat, event.lngLat.lng]),
    );
    map.current = instance;
    return () => {
      instance.remove();
      map.current = null;
    };
    // One map per mount: printable only matters as it is made.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    instance.getCanvas().style.cursor = onPick ? "crosshair" : "";
  }, [onPick, ready]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready) return;
    // maplibre-gl types GeoJSON from @types/geojson, which this app does not install.
    const set = (id: string, data: FeatureCollection) =>
      (instance.getSource(id) as GeoJSONSource).setData(data as Parameters<GeoJSONSource["setData"]>[0]);
    set("routes", collection((layers.routes ?? []).filter((r) => r.path.length > 1).map((r) => line(r.path, { added: r.added }))));
    set("zone", collection(layers.zone && layers.zone.length > 1 ? [line(layers.zone, { active: layers.zoneActive ?? true })] : []));
    set("queues", collection((layers.queues ?? []).filter((q) => q.length > 1).map((q) => line(q))));
    const ends = [
      layers.a && { label: "A", at: layers.a },
      layers.b && { label: "B", at: layers.b },
    ].filter(Boolean) as { label: string; at: LatLng }[];
    set(
      "ends",
      collection(
        ends.map(({ label: text, at }) => ({
          type: "Feature",
          properties: { label: text },
          geometry: { type: "Point", coordinates: [at[1], at[0]] },
        })),
      ),
    );
  }, [layers, ready]);

  const fitKey = fit?.map((p) => p.join(",")).join(";") ?? "";
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || !fit || fit.length === 0) return;
    const bounds = new LngLatBounds();
    for (const [lat, lng] of fit) bounds.extend([lng, lat]);
    instance.resize();
    instance.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
    // fitKey stands for fit: refit only when the points change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, ready]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || !focus) return;
    instance.flyTo({ center: [focus.at[1], focus.at[0]], zoom: focus.zoom, duration: 800 });
  }, [focus, ready]);

  const snapshot = useRef(onSnapshot);
  useEffect(() => {
    snapshot.current = onSnapshot;
  }, [onSnapshot]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || !printable) return;
    // Not while printing: the live map is hidden then and redraws at no size.
    const take = () => {
      if (window.matchMedia("print").matches || !container.current?.offsetWidth) return;
      snapshot.current?.(instance.getCanvas().toDataURL("image/png"));
    };
    instance.on("idle", take);
    // It may have settled already: draw once more so the picture is taken.
    instance.triggerRepaint();
    return () => {
      instance.off("idle", take);
    };
  }, [ready, printable]);

  return (
    <div
      ref={container}
      role="region"
      aria-label={label}
      className={`w-full overflow-hidden rounded-2xl border border-ink shadow-hard ${className}`}
    />
  );
}
