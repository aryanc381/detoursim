"use client";

import { GoogleGenAI, InteractionWebRTCTransport } from "@google/genai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";

/**
 * Walk a place with Genie 4: photos in, a world out that you move through
 * with W A S D and look around in with the arrow keys. Gemini writes one
 * description from all the photos; Genie starts from the chosen one.
 */

type GenieKey = "key_w" | "key_a" | "key_s" | "key_d" | "arrow_up" | "arrow_down" | "arrow_left" | "arrow_right";

const KEYS: Record<string, GenieKey> = {
  w: "key_w",
  a: "key_a",
  s: "key_s",
  d: "key_d",
  ArrowUp: "arrow_up",
  ArrowDown: "arrow_down",
  ArrowLeft: "arrow_left",
  ArrowRight: "arrow_right",
};

/** One-click scene changes: a short label, and what Genie is told. */
const CHANGES = [
  { label: "Close a lane", text: "Orange-and-white barricades close the left lane for construction work" },
  { label: "Rush hour", text: "Evening rush hour: traffic is jammed and barely moving" },
  { label: "Night", text: "Night falls and the street lights come on" },
  { label: "Monsoon rain", text: "Heavy monsoon rain starts, with puddles on the road" },
];

const LENGTHS = [30, 60, 120];
const DOLLARS_PER_SECOND = 0.1;

interface Photo {
  id: string;
  file: File;
  url: string;
}

type Connection = Awaited<ReturnType<GoogleGenAI["interactions"]["connect"]>>;
type Phase = "idle" | "connecting" | "live" | "ending" | "ended";

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the photo"));
    image.src = url;
  });

/** A smaller JPEG for Gemini to read, at most 1280 px on the long side. */
async function shrink(photo: Photo): Promise<Blob> {
  const image = await loadImage(photo.url);
  const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode"))), "image/jpeg", 0.85),
  );
}

/**
 * Genie's seed: the centre of the photo cropped to 16:9 at 640×360, as
 * base64 JPEG. Over WebRTC a control message must fit in 64 KB, so the
 * quality drops until it does.
 */
async function seedImage(photo: Photo): Promise<string> {
  const image = await loadImage(photo.url);
  const { naturalWidth: w, naturalHeight: h } = image;
  const cropW = Math.min(w, (h * 16) / 9);
  const cropH = (cropW * 9) / 16;
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  canvas.getContext("2d")!.drawImage(image, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, 640, 360);
  for (let quality = 0.8; quality > 0.2; quality -= 0.1) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (data.length < 60_000) return data;
  }
  return canvas.toDataURL("image/jpeg", 0.2).split(",")[1];
}

const GLYPHS: Partial<Record<GenieKey, string>> = {
  arrow_up: "↑",
  arrow_down: "↓",
  arrow_left: "←",
  arrow_right: "→",
};

/** One on-screen key: held while pressed, like the keyboard. */
function Key({
  k,
  label,
  held,
  live,
  press,
}: {
  k: GenieKey;
  label: string;
  held: boolean;
  live: boolean;
  press: (key: GenieKey, down: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={held}
      disabled={!live}
      className={`walk-key w-11 ${held ? "walk-key-held" : ""}`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        press(k, true);
      }}
      onPointerUp={() => press(k, false)}
      onPointerCancel={() => press(k, false)}
    >
      {GLYPHS[k] ?? label}
    </button>
  );
}

export function Walk() {
  const t = useT();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [startId, setStartId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [describing, setDescribing] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [seconds, setSeconds] = useState(60);
  const [phase, setPhase] = useState<Phase>("idle");
  const [left, setLeft] = useState(0);
  const [held, setHeld] = useState<Set<GenieKey>>(new Set());
  const [change, setChange] = useState("");

  const video = useRef<HTMLVideoElement>(null);
  const connection = useRef<Connection | null>(null);
  const heldRef = useRef<Set<GenieKey>>(new Set());

  const start = photos.find((p) => p.id === startId) ?? photos[0];

  const addFiles = (files: FileList | File[]) => {
    const added = Array.from(files)
      .filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type))
      .slice(0, 6 - photos.length)
      .map((file) => ({ id: Math.random().toString(36).slice(2), file, url: URL.createObjectURL(file) }));
    if (added.length === 0) return;
    setPhotos((current) => [...current, ...added]);
    setStartId((current) => current ?? added[0].id);
    setDescription("");
  };

  const useSample = async () => {
    const blob = await (await fetch("/sample/ganeshkhind-metro-flyover.jpg")).blob();
    addFiles([new File([blob], "ganeshkhind.jpg", { type: "image/jpeg" })]);
  };

  const describe = async () => {
    if (!start) return;
    setDescribing(true);
    setMessage({
      text: photos.length === 1 ? t("Gemini is reading the photo…") : t("Gemini is reading all {count} photos…", { count: photos.length }),
    });
    try {
      const form = new FormData();
      for (const photo of photos) form.append("photo", await shrink(photo), photo.file.name.replace(/\.\w+$/, ".jpg"));
      form.set("start", String(photos.indexOf(start)));
      const response = await fetch("/api/walk/describe", { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? t("Describing failed ({status})", { status: response.status }));
      setDescription(body.description);
      setMessage(null);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setDescribing(false);
    }
  };

  const send = useCallback(async (event: Record<string, unknown> & { event_type: string }) => {
    try {
      await connection.current?.send(event as never);
    } catch {
      // A key sent as the session closes is of no consequence.
    }
  }, []);

  const press = useCallback(
    (key: GenieKey, down: boolean) => {
      const keys = heldRef.current;
      if (down === keys.has(key)) return;
      if (down) keys.add(key);
      else keys.delete(key);
      setHeld(new Set(keys));
      void send({ event_type: "user_action", action: down ? "key_down" : "key_up", input: key });
    },
    [send],
  );

  const end = useCallback(async () => {
    const current = connection.current;
    if (!current) return;
    setPhase("ending");
    for (const key of heldRef.current) await send({ event_type: "user_action", action: "key_up", input: key });
    heldRef.current = new Set();
    setHeld(new Set());
    try {
      await current.complete();
    } catch {
      await current.cancel().catch(() => undefined);
    }
  }, [send]);

  const begin = async () => {
    if (!start || !video.current) return;
    setPhase("connecting");
    setMessage({ text: t("Starting Genie… the first frame takes about 5–10 seconds.") });
    try {
      const [response, seed] = await Promise.all([fetch("/api/walk/session", { method: "POST" }), seedImage(start)]);
      const session = await response.json();
      if (!response.ok) throw new Error(session.error ?? t("Genie could not start ({status})", { status: response.status }));

      const ai = new GoogleGenAI({ apiKey: session.token, httpOptions: { apiVersion: "v1beta" } });
      const transport = new InteractionWebRTCTransport({ videoElement: video.current });
      const opened = await ai.interactions.connect(session.interactionId, { transport, api_version: "v1beta" });
      connection.current = opened;
      await opened.send({
        event_type: "world_setup",
        world_prompt: { text: description || "A street in Pune, India, with traffic." },
        reference_image: { mime_type: "image/jpeg", data: seed },
      } as never);

      let live = false;
      for await (const event of opened.receive() as AsyncGenerator<{ event_type?: string; error?: { message?: string } }>) {
        if (!live && event.event_type === "step.start") {
          live = true;
          setPhase("live");
          setMessage(null);
          setLeft(seconds);
        }
        if (event.event_type === "error") throw new Error(event.error?.message ?? "Genie reported an error");
      }
      setMessage({ text: t("The walk has ended. Start walking to go again from the start photo.") });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), error: true });
      await connection.current?.cancel().catch(() => undefined);
    } finally {
      connection.current = null;
      heldRef.current = new Set();
      setHeld(new Set());
      setPhase("ended");
    }
  };

  // Count down while live; end the session when time is up.
  useEffect(() => {
    if (phase !== "live") return;
    if (left <= 0) {
      void end();
      return;
    }
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, left, end]);

  // Keyboard: W A S D to move, arrows to look. Not while typing.
  useEffect(() => {
    if (phase !== "live") return;
    const typing = (event: KeyboardEvent) =>
      event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
    const handle = (down: boolean) => (event: KeyboardEvent) => {
      const key = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!key || typing(event) || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      if (!event.repeat) press(key, down);
    };
    const keydown = handle(true);
    const keyup = handle(false);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
    };
  }, [phase, press]);

  // Never leave a session running, and billing, after the page goes away.
  useEffect(() => {
    const stop = () => void connection.current?.cancel().catch(() => undefined);
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  const busy = phase === "connecting" || phase === "live" || phase === "ending";

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="walk-photos" className="flex flex-col gap-4">
        <div>
          <h2 id="walk-photos" className="font-display text-[1.75rem] leading-tight">
            {t("Photos of the place")}
          </h2>
          <p className="mt-1 max-w-[62ch] text-sm text-ink-soft">
            {t("Up to six, from different spots and angles. The walk starts from the one marked as the start; Gemini reads the rest so what they show is there when you turn.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            aria-label={t("Add photos")}
            disabled={busy || photos.length >= 6}
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          {photos.length === 0 && (
            <button type="button" className="btn-quiet" onClick={useSample}>
              {t("Use the Ganeshkhind Road sample photo")}
            </button>
          )}
        </div>
        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((photo, i) => {
              const isStart = photo.id === start?.id;
              return (
                <li
                  key={photo.id}
                  className={`relative overflow-hidden rounded-2xl border bg-card ${isStart ? "border-ink shadow-hard" : "border-rule"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
                  <img src={photo.url} alt={t("Photo {n}", { n: i + 1 })} className="aspect-video w-full object-cover" />
                  <div className="flex items-center gap-2 p-2">
                    {isStart ? (
                      <span className="rounded-full bg-metro-pink px-2.5 py-1 text-xs font-semibold">{t("Walk starts here")}</span>
                    ) : (
                      <button
                        type="button"
                        className="btn-quiet"
                        disabled={busy}
                        onClick={() => {
                          setStartId(photo.id);
                          setDescription("");
                        }}
                      >
                        {t("Start here")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-quiet ml-auto"
                      disabled={busy}
                      onClick={() => {
                        URL.revokeObjectURL(photo.url);
                        setPhotos((current) => current.filter((p) => p.id !== photo.id));
                        if (isStart) setStartId(null);
                        setDescription("");
                      }}
                    >
                      {t("Remove")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {photos.length > 0 && (
        <section aria-labelledby="walk-scene" className="flex flex-col gap-3">
          <h2 id="walk-scene" className="font-display text-[1.75rem] leading-tight">
            {t("What is around")}
          </h2>
          <p className="max-w-[62ch] text-sm text-ink-soft">
            {t("Genie builds the world from the start photo and this description. Edit it to add what the photos miss.")}
          </p>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={busy}
            rows={6}
            placeholder={t("Let Gemini describe the place from the photos, or write it yourself.")}
            className="max-w-3xl rounded-xl border border-rule bg-card p-3 text-sm leading-relaxed"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={describe} disabled={busy || describing}>
              {describing ? t("Describing…") : description ? t("Describe again") : t("Describe the place")}
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="walk-go" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <h2 id="walk-go" className="font-display text-[1.75rem] leading-tight">
            {t("Walk it")}
          </h2>
          <label className="ml-auto flex items-center gap-2 text-sm">
            <span className="text-ink-soft">{t("Length")}</span>
            <select value={seconds} disabled={busy} onChange={(event) => setSeconds(Number(event.target.value))}>
              {LENGTHS.map((s) => (
                <option key={s} value={s}>
                  {s < 60 ? t("{n} seconds", { n: s }) : t("{n} minute(s)", { n: s / 60 })} ({t("about ${dollars}", { dollars: (s * DOLLARS_PER_SECOND).toFixed(0) })})
                </option>
              ))}
            </select>
          </label>
          {phase === "live" || phase === "ending" ? (
            <button type="button" className="btn-ink" onClick={end} disabled={phase === "ending"}>
              {phase === "ending" ? t("Ending…") : t("End walk")}
            </button>
          ) : (
            <button type="button" className="btn-pink" onClick={begin} disabled={!start || phase === "connecting"}>
              {phase === "connecting" ? t("Starting…") : t("Start walking")}
            </button>
          )}
        </div>

        {message && (
          <p
            role="status"
            className={`max-w-[70ch] rounded-xl border px-3 py-2 text-sm ${message.error ? "border-danger/40 bg-white text-danger" : "border-sky bg-sky-soft"}`}
          >
            {message.text}
          </p>
        )}

        <div className="relative aspect-video w-full overflow-hidden rounded-[22px] border-2 border-ink bg-ink shadow-hard">
          <video ref={video} className="size-full object-cover" playsInline autoPlay />
          {phase !== "live" && phase !== "ending" && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-paper/80">
              {start && phase !== "connecting" ? (
                <p className="max-w-[40ch] text-sm">{t("Start walking to step into the start photo.")}</p>
              ) : phase === "connecting" ? (
                <p className="text-sm">{t("Building the world…")}</p>
              ) : (
                <p className="max-w-[40ch] text-sm">{t("Add a photo of the place to walk it.")}</p>
              )}
            </div>
          )}
          {(phase === "live" || phase === "ending") && (
            <span className="absolute top-3 right-3 rounded-full bg-ink/80 px-3 py-1 text-sm font-semibold text-paper tabular-nums">
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-start gap-8">
          <div className="flex flex-col items-center gap-1.5" aria-label={t("Move")}>
            <Key k="key_w" label="W" held={held.has("key_w")} live={phase === "live"} press={press} />
            <div className="flex gap-1.5">
              <Key k="key_a" label="A" held={held.has("key_a")} live={phase === "live"} press={press} />
              <Key k="key_s" label="S" held={held.has("key_s")} live={phase === "live"} press={press} />
              <Key k="key_d" label="D" held={held.has("key_d")} live={phase === "live"} press={press} />
            </div>
            <span className="text-xs text-ink-soft">{t("Move")}</span>
          </div>
          <div className="flex flex-col items-center gap-1.5" aria-label={t("Look around")}>
            <Key k="arrow_up" label={t("Look up")} held={held.has("arrow_up")} live={phase === "live"} press={press} />
            <div className="flex gap-1.5">
              <Key k="arrow_left" label={t("Look left")} held={held.has("arrow_left")} live={phase === "live"} press={press} />
              <Key k="arrow_down" label={t("Look down")} held={held.has("arrow_down")} live={phase === "live"} press={press} />
              <Key k="arrow_right" label={t("Look right")} held={held.has("arrow_right")} live={phase === "live"} press={press} />
            </div>
            <span className="text-xs text-ink-soft">{t("Look around")}</span>
          </div>

          <form
            className="flex min-w-72 flex-1 flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!change.trim()) return;
              void send({ event_type: "input", content: [{ type: "text", text: change.trim() }] });
              setChange("");
            }}
          >
            <label className="text-[13px] font-medium text-ink-soft" htmlFor="walk-change">
              {t("Change the scene while you walk")}
            </label>
            <div className="flex gap-2">
              <input
                id="walk-change"
                className="flex-1"
                value={change}
                placeholder={t("Close the left lane with barricades")}
                onChange={(event) => setChange(event.target.value)}
                disabled={phase !== "live"}
              />
              <button type="submit" disabled={phase !== "live" || !change.trim()}>
                {t("Send")}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {CHANGES.map(({ label, text }) => (
                <button
                  key={label}
                  type="button"
                  className="btn-quiet"
                  disabled={phase !== "live"}
                  onClick={() => void send({ event_type: "input", content: [{ type: "text", text }] })}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          </form>
        </div>
        <p className="max-w-[70ch] text-xs text-ink-soft">
          {t("Genie 4 imagines the world as you move: places the photos do not show are invented, and it is most consistent in the first minute. Sessions stop at two minutes and cost about $0.10 a second.")}
        </p>
      </section>
    </div>
  );
}
