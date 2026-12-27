import { closeSync, readFileSync } from "node:fs";
import { openLibraryFile, workspaceOf } from "./computer.js";
import { config, LOCAL_STT_URL } from "./config.js";
import { readBodyWithinLimit } from "./hardening.js";
import { studioDesktopReady, studioExec } from "./studioexec.js";
import { captionsFromSpeech, validCaptions } from "./studiocaptions.js";
import { captionsFromWords, wordsFromSpeech } from "./studiowords.js";
import { energyOf, proposeRetakes, type RoughStrength } from "./studioretakes.js";
import { wavOf } from "./voice/vad.js";
import type { BotRecord } from "./store.js";
import type { StudioStory } from "./videostudio.js";
import { validStudioMotion } from "./studiomotion.js";
import { MAX_ROUGH_CUTS, MAX_ROUGH_SECONDS, roughSource, type RoughReview } from "./studioroughcut.js";
import { reviewRush } from "./studioroughanalysis.js";

const MAX_RUSH_SECONDS = MAX_ROUGH_SECONDS;
type StudioCaption = ReturnType<typeof captionsFromWords>[number];
type StudioWord = ReturnType<typeof wordsFromSpeech>[number];
const RATE = 16_000;
const template = () => readFileSync(new URL("../templates/moneyprinter/rush.py", import.meta.url), "utf8");

/** The step a long rush job is at, for its progress bar (studio.job.stage.*). */
export type RushStage = (stage: "reading" | "listening" | "cutting") => void;

export async function storyFromRush(bot: BotRecord, args: Record<string, unknown>, signal: AbortSignal, onStage: RushStage = () => {}): Promise<StudioStory> {
  const file = typeof args.file === "string" ? args.file.replace(/^(?:~|\/root)\/files\//, "") : "";
  if (!/^uploads\/[^/\\\x00-\x1f]{1,180}\.(mp4|mov|webm)$/i.test(file)) {
    throw new Error("Choisis un rush MP4, MOV ou WebM dans les fichiers envoyés à ce bot.");
  }
  const start = args.start_seconds ?? 0;
  const length = args.duration_seconds ?? 30;
  if (typeof start !== "number" || !Number.isFinite(start) || start < 0 || start >= 86_400 ||
    typeof length !== "number" || !Number.isFinite(length) || length < 0.5 || length > MAX_RUSH_SECONDS || start + length > 86_400) {
    throw new Error("Indique un point de départ valide et une durée de 0,5 seconde à 5 minutes.");
  }
  const aspect = args.aspect;
  if (aspect !== undefined && aspect !== "wide" && aspect !== "vertical" && aspect !== "square" && aspect !== "portrait") throw new Error("Format vidéo invalide.");
  const language = args.language ?? "auto";
  if (typeof language !== "string" || !/^(?:auto|[a-z]{2})$/.test(language)) throw new Error("Indique le code langue du rush, ou laisse la détection automatique.");
  onStage("reading");
  const { info, pcm } = await decodeRush(bot, file, start, length, signal, args.rough_cut === true);
  const motion = args.motion;
  if (!validStudioMotion(motion, info.seconds)) {
    throw new Error("Indique un titre, 2 à 4 étapes et une frise comprise dans le clip (0,5 à 30 secondes).");
  }
  onStage("listening");
  const { captions, words } = pcm.length ? await recognize(pcm, info.seconds, language, signal) : { captions: [], words: [] };
  signal.throwIfAborted();
  if (args.rough_cut === true) onStage("cutting");
  const filename = file.slice("uploads/".length);
  const source = { path: file, name: filename.slice(0, 100), start: 0, inPoint: start, outPoint: start + info.seconds };
  return {
    title: typeof args.title === "string" && args.title.trim() ? args.title.trim().slice(0, 110) : filename.replace(/\.[^.]+$/, "").slice(0, 110),
    aspect: aspect ?? (Math.abs(info.width / info.height - 4 / 5) <= 0.01 ? "portrait" : info.height > info.width ? "vertical" : info.width === info.height ? "square" : "wide"),
    scenes: [{ text: "", media: "", seconds: info.seconds, style: "capture" }],
    clips: [
      { ...source, id: "rush-video", kind: "visual", scale: 1, fit: aspect ? "cover" : "contain" },
      ...(info.hasAudio && pcm.length ? [{ ...source, id: "rush-audio", kind: "audio" as const, volume: 1 }] : []),
    ],
    ...(motion ? { motion: { ...motion, design: motion.design ?? "editorial" } } : {}),
    ...(args.rough_cut === true ? { roughCut: review(pcm, info, captions, words, "normal") } : {}),
    ...(words.length ? { words } : {}),
    captions, captionStyle: "editorial", audio: "", offset: 0, muted: false,
  };
}

export async function analyzeStudioRush(bot: BotRecord, story: StudioStory, signal: AbortSignal, strength: RoughStrength = "normal",
  redo: { start: number; end: number }[] = [], onStage: RushStage = () => {}) {
  const source = roughSource(story);
  if (!source) throw new Error("Ouvre un montage avec un seul rush continu de 5 minutes maximum.");
  onStage("reading");
  const { info, pcm } = await decodeRush(bot, source.visual.path, source.visual.inPoint, source.duration, signal, true);
  onStage("cutting");
  return review(pcm, { ...info, seconds: source.duration }, story.captions ?? [], story.words ?? [], strength, redo);
}

/** With word timings: the full assistant (pauses, fillers, stutters, retakes); without: the loudness and subtitles one. */
function review(pcm: Buffer, info: { seconds: number; visualMarks: number[] }, captions: StudioCaption[], words: StudioWord[],
  strength: RoughStrength, redo: { start: number; end: number }[] = []): RoughReview {
  if (!pcm.length) return visualReview(info.visualMarks);
  const legacy = reviewRush(pcm, info.seconds, captions);
  if (!words.length) return legacy;
  try {
    const cuts = proposeRetakes({ words, length: info.seconds, strength, energy: energyOf(pcm, RATE), visual: info.visualMarks, redo });
    return { cuts: cuts.slice(0, MAX_ROUGH_CUTS), highlights: legacy.highlights };
  } catch (error) {
    if ((error as Error).message === "ALL_WORDS") throw new Error("Toutes les paroles seraient coupées : choisis un réglage plus doux ou garde au moins une phrase.");
    throw error;
  }
}

function visualReview(points: number[]): RoughReview {
  return { cuts: [], highlights: points.map(time => ({ time, visual: true })) };
}

async function decodeRush(bot: BotRecord, file: string, start: number, length: number, signal: AbortSignal, visualAnalysis: boolean) {
  if (!studioDesktopReady()) throw new Error("Ce montage nécessite un bureau Linux pour le bot.");
  // Validate in the bot's own library before allowing the renderer to open its shared copy.
  try { closeSync(openLibraryFile(bot.id, file).fd); }
  catch { throw new Error("Ce rush est introuvable dans les fichiers de ce bot."); }
  const filename = file.slice("uploads/".length);
  const decoded = await studioExec(bot.id, bot.userId, workspaceOf(bot.id), ["python3", "-I", "-B", "-c", template()], 180, {
    input: JSON.stringify({ bot: bot.id, filename, start, length, visual_analysis: visualAnalysis }), binary: true, maxBytes: RATE * 2 * MAX_RUSH_SECONDS + 2048, signal,
  });
  if (decoded.code !== 0) {
    if (decoded.stderr.includes("RUSH_TIMING")) throw new Error("Le passage demandé est trop court ou se trouve après la fin du rush.");
    if (decoded.stderr.includes("RUSH_CODEC")) throw new Error("Ce format vidéo ne se lit pas dans le studio : exporte le rush en MP4 depuis ton téléphone ou ton logiciel, puis envoie-le à nouveau.");
    throw new Error("Le studio n’a pas pu lire ce rush. Vérifie le fichier vidéo.");
  }
  const split = decoded.raw.indexOf(10);
  if (split < 1 || split > 2048) throw new Error("Le studio n’a reçu aucune information vidéo.");
  const info = JSON.parse(decoded.raw.subarray(0, split).toString("utf8")) as { width: number; height: number; seconds: number; hasAudio: boolean; visualMarks: number[] };
  if (!Number.isFinite(info.width) || info.width <= 0 || !Number.isFinite(info.height) || info.height <= 0 ||
    !Number.isFinite(info.seconds) || info.seconds < 0.5 || info.seconds > MAX_RUSH_SECONDS) throw new Error("Durée ou dimensions du rush invalides.");
  const pcm = decoded.raw.subarray(split + 1);
  if (pcm.length % 2 !== 0) throw new Error("La bande-son du rush est illisible.");
  return { info, pcm };
}

async function recognize(pcm: Buffer, seconds: number, language: string, signal: AbortSignal) {
  // Timed transcription stays on the operator's internal Whisper service.
  if (config.voiceSttProvider !== "whisper-cpp" || config.voiceSttUrl !== LOCAL_STT_URL) {
    throw new Error("La transcription automatique n’est pas disponible sur ce serveur pour l’instant : ajoute les sous-titres à la main ou réessaie plus tard.");
  }
  const waveform = wavOf(new Int16Array(Uint8Array.from(pcm).buffer), RATE);
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(waveform)], { type: "audio/wav" }), "rush.wav");
  form.set("response_format", "verbose_json");
  form.set("language", language);
  form.set("temperature", "0.0");
  // One word per segment (whisper.cpp splits on words when the maximum length is 1): the word timings of the
  // animated captions, the rough cut and the ducking. The classic subtitles are grouped from the words.
  form.set("max_len", "1");
  form.set("split_on_word", "true");
  try {
    const response = await fetch(LOCAL_STT_URL + "/inference", {
      method: "POST", body: form, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(90_000, seconds * 1500))]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Whisper indisponible");
    }
    const raw = await readBodyWithinLimit(response, 16_000_000);
    if (!raw) throw new Error("Réponse vide");
    const result = JSON.parse(raw);
    const words = wordsFromSpeech(result, seconds);
    const grouped = captionsFromWords(words);
    return words.length && validCaptions(grouped, seconds) ? { captions: grouped, words } : { captions: captionsFromSpeech(result, seconds), words: [] };
  } catch {
    throw new Error("La transcription automatique n’a pas abouti pour ce rush. Réessaie dans un instant.");
  }
}
