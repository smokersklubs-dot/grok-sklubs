/**
 * Dev gallery: the video editor (StudioEditor) on a sample 9:16 film using every premium preset, with pictures drawn
 * here (no bot files, no server). `section=studio`, with `long=1` (long titles), `lang=en`, `theme=dark`,
 * `tab=shot|text|layers|graphics|film` (inspector tab), `motion=1` (animated templates and looks on the film), `plan=1` (a draft made from a plan, with storyboard cards), `follow=1` (a 16:9 interview rush whose frame follows the
 * speaker; the rush is served at /gallery-media/interview.mp4 by the test that opens it), `cutaways=1` (cutaways over speech with the owner's pictures and a reference video's pacing, galleryCutaways.ts). Development only.
 */
import { wordsFromCaptions } from "../../../server/src/studiowords";
import { useEffect, useState } from "react";
import { setMediaSource, type Story } from "../lib/studioStory";
import { useStore } from "../store";
import { StudioEditor } from "../components/StudioEditor";
import { VideoStudio } from "../components/VideoStudio";
import type { FixtureOptions } from "./fixtures";
import { buildPreset } from "../../../server/src/studiomotionpresets";
import { newEffect } from "../../../server/src/studioeffects";
import { safeAreaOf } from "../../../server/src/studioplatforms";
import { makePlan, storyFromPlan } from "../../../server/src/studioplan";
import { cutawayFilm, filesFetch, pacingFetch } from "./galleryCutaways";
import { cropOf, trackPath, type StudioTrack, type StudioTrackMode } from "../../../server/src/studioreframe";

type Paint = (c: CanvasRenderingContext2D, w: number, h: number) => void;
function picture(w: number, h: number, paint: Paint) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  paint(canvas.getContext("2d")!, w, h);
  return canvas.toDataURL("image/jpeg", 0.9);
}
const ridge = (c: CanvasRenderingContext2D, w: number, h: number, base: number, amp: number, seed: number, color: string) => {
  c.fillStyle = color; c.beginPath(); c.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) c.lineTo(x, base + Math.sin(x / w * 7 + seed) * amp * 0.6 + Math.sin(x / w * 19 + seed * 3) * amp * 0.25);
  c.lineTo(w, h); c.closePath(); c.fill();
};
const sunset: Paint = (c, w, h) => {
  const sky = c.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, "#1d2b59"); sky.addColorStop(0.45, "#c45c6a"); sky.addColorStop(1, "#ffc27a");
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  const glow = c.createRadialGradient(w * 0.62, h * 0.56, 0, w * 0.62, h * 0.56, h * 0.5);
  glow.addColorStop(0, "rgba(255,236,190,1)"); glow.addColorStop(0.12, "rgba(255,214,150,.9)"); glow.addColorStop(1, "rgba(255,180,120,0)");
  c.fillStyle = glow; c.fillRect(0, 0, w, h);
  ridge(c, w, h, h * 0.55, h * 0.06, 1, "#6a3f5c");
  const sea = c.createLinearGradient(0, h * 0.6, 0, h);
  sea.addColorStop(0, "#e59a72"); sea.addColorStop(1, "#23305a");
  c.fillStyle = sea; c.fillRect(0, h * 0.6, w, h * 0.4);
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(255,226,180,${0.5 - i / 140})`; c.fillRect(w * 0.62 - (30 - i % 7 * 6) * w / 640, h * (0.61 + i * 0.006), (60 - i % 5 * 9) * w / 640, h * 0.002); }
  ridge(c, w, h, h * 0.86, h * 0.03, 4, "#1a1630");
};
const cliff: Paint = (c, w, h) => {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#8fc6e8"); sky.addColorStop(0.55, "#e6f1f4"); sky.addColorStop(0.56, "#2f7f9a"); sky.addColorStop(1, "#0f3d55");
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  c.fillStyle = "#f4f1e8"; c.beginPath(); c.moveTo(0, h * 0.2); c.lineTo(w * 0.42, h * 0.28); c.lineTo(w * 0.5, h * 0.62); c.lineTo(w * 0.36, h); c.lineTo(0, h); c.fill();
  c.fillStyle = "#5f8f4a"; c.beginPath(); c.moveTo(0, h * 0.17); c.lineTo(w * 0.44, h * 0.26); c.lineTo(w * 0.42, h * 0.3); c.lineTo(0, h * 0.24); c.fill();
  for (let i = 0; i < 40; i++) { c.fillStyle = "rgba(255,255,255,.35)"; c.fillRect(w * (0.5 + (i * 37 % 50) / 100), h * (0.6 + (i * 13 % 40) / 100), w * 0.06, 2); }
  c.fillStyle = "#fff"; c.beginPath(); c.moveTo(w * 0.7, h * 0.52); c.lineTo(w * 0.78, h * 0.52); c.lineTo(w * 0.74, h * 0.4); c.fill();
};
const night: Paint = (c, w, h) => {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#090d1f"); sky.addColorStop(1, "#2a2350");
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const bw = w * (0.05 + (i * 7 % 5) / 60), bx = (i * 0.041 % 1) * w, bh = h * (0.25 + (i * 11 % 9) / 20);
    c.fillStyle = i % 2 ? "#141a33" : "#1b2142"; c.fillRect(bx, h - bh, bw, bh);
    for (let y = h - bh + 8; y < h - 6; y += 14) for (let x = bx + 5; x < bx + bw - 5; x += 10)
      if ((x * 3 + y * 7 + i) % 5 < 2) { c.fillStyle = (x + y) % 3 ? "#ffcf7a" : "#9fd3ff"; c.fillRect(x, y, 4, 6); }
  }
  c.fillStyle = "#f6f0d8"; c.beginPath(); c.arc(w * 0.8, h * 0.18, h * 0.06, 0, Math.PI * 2); c.fill();
};
const media: Record<string, string> = {};
function ensureMedia() {
  if (media["uploads/coucher.jpg"]) return;
  media["uploads/coucher.jpg"] = picture(1280, 720, sunset);
  media["uploads/falaise.jpg"] = picture(720, 1080, cliff);
  media["uploads/ville.jpg"] = picture(1280, 853, night);
  media["uploads/appli.jpg"] = "/promo/poster.jpg";
  media["uploads/interview.mp4"] = "/gallery-media/interview.mp4";
  // A soft drum-like pulse stands in for the music (and a murmur for the ambient sound), so the waveforms show.
  const song = (seconds: number, beat: (t: number) => number) => {
    const rate = 8000, n = rate * seconds, wav = new Uint8Array(44 + n * 2), v = new DataView(wav.buffer);
    [..."RIFF"].forEach((ch, i) => v.setUint8(i, ch.charCodeAt(0))); v.setUint32(4, 36 + n * 2, true); [..."WAVEfmt "].forEach((ch, i) => v.setUint8(8 + i, ch.charCodeAt(0)));
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    [..."data"].forEach((ch, i) => v.setUint8(36 + i, ch.charCodeAt(0))); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(beat(i / rate) * 12000), true);
    return URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
  };
  media["uploads/soleil-ete.wav"] = song(14, t => Math.sin(t * 2 * Math.PI * 110) * Math.exp(-((t % 0.5) * 9)) * (0.55 + 0.45 * Math.sin(t / 2)));
  media["audio/score-test.wav"] = media["uploads/soleil-ete.wav"];
  media["uploads/vagues.wav"] = song(6, t => Math.sin(t * 2 * Math.PI * 180 + Math.sin(t * 7) * 3) * (0.25 + 0.2 * Math.sin(t * 1.7) ** 2));
}

/** The sample film with two animated templates, brand colours and a look (phase 2 of the studio). */
export function motionFilm(film: Story, lang: "fr" | "en"): Story {
  const safe = safeAreaOf(film.platform);
  const title = buildPreset({ id: "title-pop", start: 0.3, values: { title: lang === "fr" ? "Été 2026" : "Summer 2026" } }, "g1", safe);
  const lower = buildPreset({ id: "lower-card", start: 5.6, values: { name: "Camille", role: lang === "fr" ? "Voyageuse" : "Traveller" } }, "g2", safe);
  const layers = [title, lower].flatMap(b => "error" in b ? [] : b.layers);
  return { ...film, layers, brand: { colors: ["#e8473c", "#ffd23f", "#ffffff"] }, effects: [newEffect("grain", 11), newEffect("vignette", 12)] };
}

/** A draft built from a plan (F18), with a note on one card and an earlier option on another (F11). */
export function planFilm(lang: "fr" | "en"): Story {
  const fr = lang === "fr";
  const plan = makePlan({ hook: fr ? "Un été au bord de l’eau, en 20 secondes" : "A summer by the water, in 20 seconds", target: 20, presenter: "voice", music: true,
    assumptions: [fr ? "Voix de synthèse, ton chaleureux" : "Synthetic voice, warm tone"],
    shots: [
      { narration: fr ? "On est partis tôt, juste avant le lever du soleil." : "We left early, just before sunrise.", visual: fr ? "Coucher de soleil sur l’eau" : "Sunset over the water", source: "user", media: "uploads/coucher.jpg" },
      { narration: fr ? "Trois jours, deux cents kilomètres." : "Three days, two hundred kilometres.", visual: fr ? "Compteur de kilomètres" : "Kilometre counter", source: "graphic", preset: "data-counter", values: { value: 200, suffix: " km", label: fr ? "parcourus" : "travelled" } },
      { narration: fr ? "Les falaises au matin." : "The cliffs in the morning.", visual: fr ? "Falaises en plan large" : "Wide shot of the cliffs", source: "user", media: "uploads/falaise.jpg" },
      { narration: fr ? "Un dîner sur le port." : "Dinner at the harbour.", visual: fr ? "Port de nuit, lumières" : "Harbour at night, lights", source: "ai" },
      { narration: fr ? "Abonne-toi pour la suite !" : "Follow for more!", visual: fr ? "Appel à s’abonner" : "Follow call", source: "graphic", preset: "cta-follow" },
    ],
  }, { picture: { usd: 0.25, known: false } }, fr ? "Trois jours, 200 kilomètres" : "Three days, 200 kilometres");
  if ("error" in plan) throw Error(plan.error);
  plan.shots[2] = { ...plan.shots[2], option: 2, options: [{ n: 1, narration: fr ? "Puis la falaise." : "Then the cliff.", visual: fr ? "Falaise" : "Cliff", source: "user", media: "uploads/falaise.jpg" }] };
  plan.shots[3] = { ...plan.shots[3], review: { state: "revise", note: fr ? "Plutôt une photo de groupe" : "A group photo instead" } };
  plan.shots[0] = { ...plan.shots[0], review: { state: "accepted" } };
  return storyFromPlan(plan, { title: fr ? "Escapade d’été" : "Summer getaway", aspect: "vertical", platform: "tiktok", music: "uploads/soleil-ete.wav" }) as unknown as Story;
}

/** What the analysis would find in the interview rush: the speaker on the left, then on the right after 1.5 s (F4). */
export function interviewTrack(mode: StudioTrackMode = "auto"): StudioTrack {
  const seen = Array.from({ length: 18 }, (_, i) => [Math.round(i / 6 * 1000) / 1000, i < 9 ? 0.24 : 0.79, 0.375] as [number, number, number]);
  const crop = cropOf(16, 9, 9, 16);
  return { of: "uploads/interview.mp4", mode, crop, seen, path: trackPath(seen, undefined, mode, crop) };
}
/** The split view of the same rush (F4): the speaker on the left in the top half, a guest on the right in the bottom half. */
export function splitTrack(mode: StudioTrackMode = "auto"): StudioTrack {
  const crop = cropOf(16, 9, 18, 16);
  const at = (x: number) => Array.from({ length: 18 }, (_, i) => [Math.round(i / 6 * 1000) / 1000, x, 0.4] as [number, number, number]);
  const seen = at(0.24), second = at(0.79);
  return { of: "uploads/interview.mp4", mode, crop, seen, path: trackPath(seen, undefined, mode, crop), split: { seen: second, path: trackPath(second, undefined, mode, crop) } };
}
/** The sample film whose first shot is a 16:9 interview rush followed in the 9:16 frame. */
export function followFilm(film: Story): Story {
  const [first, ...rest] = film.scenes;
  const { camera: _c, focus: _f, textStyle: _t, ...plain } = first;
  return { ...film, scenes: [{ ...plain, text: "", media: "uploads/interview.mp4", seconds: 3, track: interviewTrack() }, ...rest] };
}

export function sampleFilm(lang: "fr" | "en", long: boolean): Story {
  const film = baseFilm(lang, long);
  // Word-by-word captions from the subtitles, one word marked as important, made for TikTok, music lowered under speech.
  const words = wordsFromCaptions(film.captions ?? []).map((w, i) => i === 3 ? { ...w, em: true as const } : w);
  return { ...film, platform: "tiktok", words, wordStyle: { look: "highlight", perLine: 3, place: "bottom", ink: "#ffffff", accent: "#ffd23f" },
    ducking: { db: 12, tracks: ["music"] } };
}

function baseFilm(lang: "fr" | "en", long: boolean): Story {
  const fr = lang === "fr";
  const say = (a: string, b: string) => (fr ? a : b) + (long ? (fr ? " — une très longue phrase pour vérifier que le titre passe à la ligne proprement" : " — a very long sentence to check that the title wraps cleanly") : "");
  return {
    title: fr ? "Escapade d’été" : "Summer getaway", aspect: "vertical", audio: "uploads/soleil-ete.wav", offset: 0, muted: false,
    look: "warm", captionStyle: "editorial", beats: Array.from({ length: 24 }, (_, i) => 0.5 + i * 0.5),
    scenes: [
      { text: say("Un été au bord de l’eau", "A summer by the water"), seconds: 3, style: "capture", media: "uploads/coucher.jpg", camera: "ken-burns", textStyle: "words", focus: { x: 0.62, y: 0.55 } },
      { text: say("Partir tôt", "Leave early"), seconds: 2.5, style: "capture", media: "uploads/falaise.jpg", transition: "fade", camera: "push-in", textStyle: "mask" },
      { text: say("Préparé avec Sklubot", "Made with Sklubot"), seconds: 3, style: "capture", media: "uploads/appli.jpg", transition: "slide", camera: "parallax", textStyle: "lower-third" },
      { text: say("Le soir tombe", "Night falls"), seconds: 2.5, style: "capture", media: "uploads/ville.jpg", transition: "blur", camera: "ken-burns", textStyle: "letters" },
      { text: say("À bientôt", "See you soon"), seconds: 2, style: "editorial", media: "", transition: "fade-black", textStyle: "words" },
    ],
    captions: [
      { start: 0.4, end: 2.9, text: fr ? "On a tout filmé au téléphone." : "We shot everything on a phone." },
      { start: 3.2, end: 5.4, text: fr ? "Le montage s’est fait tout seul." : "The edit almost made itself." },
      { start: 8.6, end: 10.8, text: fr ? "Et la musique donne le rythme." : "And the music sets the pace." },
    ],
    markers: [{ t: 3 }, { t: 8 }],
    clips: [
      { id: "logo", kind: "visual", name: "Logo", path: "uploads/appli.jpg", start: 11, inPoint: 0, outPoint: 2, x: 0.5, y: 0.2, scale: 0.35, opacity: 0.9,
        keys: [{ t: 0, scale: 0.2, opacity: 0 }, { t: 0.8, scale: 0.35, opacity: 0.9 }] },
      { id: "vagues", kind: "audio", name: fr ? "Vagues" : "Waves", path: "uploads/vagues.wav", start: 0.5, inPoint: 0, outPoint: 5, volume: 0.6 },
    ],
  };
}

/** Sample projects for the Studio's home (`home=1`): two exported, one without any picture. */
function homeProjects(en: boolean) {
  const hour = 3_600_000, now = Date.now();
  const p = (title: string, thumb: string | undefined, seconds: number, aspect: string, ago: number, exported: boolean, i: number) =>
    ({ token: "gallery-" + i, title, botId: "gallery-bot", thumb, seconds, aspect, updatedAt: now - ago, exported });
  return [
    p(en ? "Summer getaway" : "Escapade d’été", "uploads/coucher.jpg", 13, "vertical", 4 * 60_000, false, 1),
    p(en ? "Cliff walk" : "Balade sur la falaise", "uploads/falaise.jpg", 48, "vertical", 26 * hour, true, 2),
    p(en ? "City by night" : "La ville la nuit", "uploads/ville.jpg", 12, "square", 4 * 24 * hour, true, 3),
    p(en ? "App launch" : "Lancement de l’appli", "uploads/appli.jpg", 20, "wide", 6 * 24 * hour, false, 4),
    p(en ? "Untitled test" : "Essai sans titre", undefined, 8, "wide", 9 * 24 * hour, false, 5),
  ];
}

export function GalleryStudio({ o }: { o: FixtureOptions }) {
  const [ready, setReady] = useState(false);
  const [tab] = useState(() => new URLSearchParams(location.search).get("tab")); // read before the gallery rewrites the address
  const [motion] = useState(() => new URLSearchParams(location.search).get("motion") === "1");
  const [planned] = useState(() => new URLSearchParams(location.search).get("plan") === "1");
  const [follow] = useState(() => new URLSearchParams(location.search).get("follow") === "1");
  const [cutaways] = useState(() => new URLSearchParams(location.search).get("cutaways") === "1");
  // `exported=1`: the film was already exported (a finished job), for web/scripts/studio-export-done.test.mjs.
  const [exported] = useState(() => new URLSearchParams(location.search).get("exported") === "1");
  // `home=1`: the Studio's home (« Commencer », « Mes montages ») on sample projects; `home=empty` without any.
  const [home] = useState(() => new URLSearchParams(location.search).get("home"));
  // `bare=1`: a new film without any media and an empty library (the empty bin), for web/scripts/studio-states.test.mjs.
  const [bare] = useState(() => new URLSearchParams(location.search).get("bare") === "1");
  useEffect(() => {
    ensureMedia();
    setMediaSource((_bot, file) => media[file] ?? "");
    const real = window.fetch;
    const plain = sampleFilm(o.lang === "en" ? "en" : "fr", o.long);
    const film: Story = bare ? { title: o.lang === "en" ? "New video" : "Nouvelle vidéo", aspect: "vertical", audio: "", offset: 0, muted: false,
      scenes: [{ style: "draw", text: "", seconds: 3, media: "" }] } : planned ? planFilm(o.lang === "en" ? "en" : "fr") : motion ? motionFilm(plain, o.lang === "en" ? "en" : "fr") : follow ? followFilm(plain) : cutaways ? cutawayFilm(plain, o.lang !== "en") : plain;
    // The editor autosaves: the gallery answers like the server (a new version each time) and keeps what was sent,
    // so web/scripts/studio-phone.test.mjs can check the drafts.
    let version = 1;
    let sharing = "private";
    const saves: unknown[] = [];
    const uploads: unknown[] = [];
    // The bot of the studio (its companion) and the messages sent to it, for web/scripts/studio-companion-ui.test.mjs.
    const asked: { text: string; attachments?: string[]; thread?: number }[] = [];
    (window as unknown as { __studioAsked: unknown[] }).__studioAsked = asked;
    (window as unknown as { __galleryStore: typeof useStore }).__galleryStore = useStore;
    useStore.setState({ selectedId: "gallery-bot", bots: { "gallery-bot": { id: "gallery-bot", name: "Juno", kind: "agent", shape: "blob", color: "#7c6cf0", hidden: false } as never } });
    (window as unknown as { __studioUploads: unknown[] }).__studioUploads = uploads;
    (window as unknown as { __studioSaves: unknown[] }).__studioSaves = saves;
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    window.fetch = (input, init) => {
      const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.endsWith("/bots/gallery-bot/uploads") && init?.method === "POST" && init.body instanceof FormData) {
        // A file dropped, imported or recorded (voice-over): kept for web/scripts/studio-voice-srt.test.mjs, answered with a known sound.
        const file = init.body.get("file") as File;
        uploads.push({ name: file.name, type: file.type, size: file.size });
        return json({ attachment: { path: "uploads/vagues.wav", name: file.name } });
      }
      if (url.endsWith("/api/bots/gallery-bot/messages") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        if (new URLSearchParams(location.search).get("fail") === "messages") return Promise.resolve(new Response(JSON.stringify({ error: "Message refusé" }), { status: 400, headers: { "Content-Type": "application/json" } }));
        asked.push({ text: body.text, attachments: body.attachments, thread: body.thread });
        return json({ row: { botId: "gallery-bot", generation: 0, seq: 100 + asked.length, rev: 1, createdAt: Date.now(), body: { kind: "message", role: "user", text: body.text } } });
      }
      if (bare && url.includes("/api/bots/gallery-bot/files?path=uploads")) return json({ entries: [] });
      // « Partager »: the sample film's page, private until shared (web/scripts/studio-library.test.mjs).
      if (!home && url.endsWith("/api/video-studio/projects")) return json({ projects: [{ token: "gallery-page", name: "artifact-video-00000000-0000-4000-8000-000000000000" }] });
      if (url.endsWith("/api/pages") && (!init?.method || init.method === "GET")) return json({ pages: [{ token: "gallery-page", url: "https://pages.exemple.test/p/gallery-page", visibility: sharing }] });
      if (url.endsWith("/api/pages/gallery-page") && init?.method === "PATCH") { sharing = JSON.parse(String(init.body)).visibility; return json({ ok: true }); }
      if (home && url.endsWith("/api/video-studio/projects")) return json({ projects: home === "empty" ? [] : homeProjects(o.lang === "en") });
      if (url.endsWith("/gallery-bot/video-studio/score") && init?.method === "POST") return json({ path: "audio/score-test.wav" });
      if (url.includes("/gallery-studio/studio.json")) return json(film);
      if (exported && url.includes("/bots/gallery-bot/studio-mp4?"))
        return json({ job: { id: "export-1", state: "ready", narration: false, language: "fr", file: { path: "files/exports/film.mp4", name: "film.mp4" } } });
      const answer = cutaways && (filesFetch(url) ?? pacingFetch(url, init));
      if (answer) return json(answer);
      if (url.includes("/api/bots/gallery-bot/video-studio/plan") && init?.method === "POST" && film.plan) {
        // The storyboard actions, answered like the server (approve, review a card).
        const body = JSON.parse(String(init.body));
        const plan = film.plan;
        if (body.action === "approve") film.plan = { ...plan, status: "approved", approvedAt: Date.now() };
        if (body.action === "review") film.plan = { ...plan, shots: plan.shots.map((x, i) => i !== body.shot - 1 ? x
          : body.state ? { ...x, review: { state: body.state, ...(body.note ? { note: body.note } : {}) } } : (({ review: _r, ...rest }) => ({ ...rest }))(x)) };
        return json({ version: ++version, story: film });
      }
      if (url.includes("/api/bots/gallery-bot/video-studio/reframe") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        return json({ track: body.split ? splitTrack(body.mode ?? "auto") : interviewTrack(body.mode ?? "auto") });
      }
      if (url.includes("/api/bots/gallery-bot/video-studio") && init?.method === "POST") {
        // Without a network the browser's fetch fails like this; web/scripts/studio-offline.test.mjs relies on it.
        if (!navigator.onLine) return Promise.reject(new TypeError("Failed to fetch"));
        saves.push(JSON.parse(String(init.body)));
        return json({ version: ++version, token: "gallery", title: film.title, botId: "gallery-bot" });
      }
      return real(input, init);
    };
    setReady(true);
    return () => { window.fetch = real; setMediaSource(null); };
  }, [o.lang, o.long, motion, planned, follow, cutaways, exported, home, bare]);
  useEffect(() => {
    if (!ready || !tab) return;
    // Optional inspector tab from the address, for screenshots: wait for the editor, then open it.
    // The redesigned Studio has a rail on the left and an inspector that follows the selection: the former tab names
    // open the same settings there (graphics: Texte; text: Légendes; film: Audio; shot / layers: select a shot / a layer).
    const timer = setInterval(() => {
      if (!document.querySelector(".studio-timeline-content")) return;
      const old = document.querySelector<HTMLButtonElement>("#studio-tab-" + tab);
      const rail = { graphics: "text", text: "captions", film: "audio", media: "media" }[tab];
      const target = old ?? (rail ? document.querySelector<HTMLButtonElement>(`.studio-rail-btn[data-tool="${rail}"]`)
        : tab === "shot" ? document.querySelector<HTMLElement>('.studio-lane[data-lane="shots"] .studio-seg-body')
        : tab === "layers" ? [...document.querySelectorAll<HTMLElement>(".studio-insp-tabs button")].find(b => b.dataset.tab === "layers") ?? null : null);
      if (!target) return;
      clearInterval(timer);
      // A shot is chosen like with the keyboard (Enter on it); the timeline selects on pointer gestures, not on clicks.
      if (tab === "shot") target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      else if (target.getAttribute("aria-pressed") !== "true") target.click();
    }, 100);
    return () => clearInterval(timer);
  }, [ready, tab]);
  if (!ready) return null;
  if (home) return <VideoStudio onClose={() => undefined} />;
  return <div className="gallery-studio" style={{ height: "100dvh", display: "flex", flexDirection: "column" }}>
    <StudioEditor bot="gallery-bot" name="artifact-video-00000000-0000-4000-8000-000000000000" preview="/gallery-studio/" version={1} editable mp4 />
  </div>;
}
