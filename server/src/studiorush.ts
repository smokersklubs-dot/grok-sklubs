import { closeSync, readFileSync } from "node:fs";
import { computerKind, openLibraryFile, workspaceOf } from "./computer.js";
import { config, LOCAL_STT_URL } from "./config.js";
import { readBodyWithinLimit } from "./hardening.js";
import { linuxExec } from "./linux.js";
import { captionsFromSpeech } from "./studiocaptions.js";
import { wavOf } from "./voice/vad.js";
import type { BotRecord } from "./store.js";
import type { StudioStory } from "./videostudio.js";
import { validStudioMotion } from "./studiomotion.js";
import { MAX_ROUGH_SECONDS, roughSource, type RoughReview } from "./studioroughcut.js";
import { reviewRush } from "./studioroughanalysis.js";

const MAX_RUSH_SECONDS = MAX_ROUGH_SECONDS;
const RATE = 16_000;
const template = () => readFileSync(new URL("../templates/moneyprinter/rush.py", import.meta.url), "utf8");

export async function storyFromRush(bot: BotRecord, args: Record<string, unknown>, signal: AbortSignal): Promise<StudioStory> {
  const file = typeof args.file === "string" ? args.file.replace(/^(?:~|\/root)\/files\//, "") : "";
  if (!/^uploads\/[^/\\\x00-\x1f]{1,180}\.(mp4|mov|webm)$/i.test(file)) {
    throw new Error("Choisis un rush MP4, MOV ou WebM dans les fichiers envoyés à ce bot.");
  }
  const start = args.start_seconds ?? 0;
  const length = args.duration_seconds ?? 30;
  if (typeof start !== "number" || !Number.isFinite(start) || start < 0 || start >= 86_400 ||
    typeof length !== "number" || !Number.isFinite(length) || length < 0.5 || length > MAX_RUSH_SECONDS || start + length > 86_400) {
    throw new Error("Indique un point de départ valide et une durée de 0,5 à 60 secondes.");
  }
  const aspect = args.aspect;
  if (aspect !== undefined && aspect !== "wide" && aspect !== "vertical" && aspect !== "square") throw new Error("Format vidéo invalide.");
  const language = args.language ?? "auto";
  if (typeof language !== "string" || !/^(?:auto|[a-z]{2})$/.test(language)) throw new Error("Indique le code langue du rush, ou laisse la détection automatique.");
  const { info, pcm } = await decodeRush(bot, file, start, length, signal, args.rough_cut === true);
  const motion = args.motion;
  if (!validStudioMotion(motion, info.seconds)) {
    throw new Error("Indique un titre, 2 à 4 étapes et une frise comprise dans le clip (0,5 à 30 secondes).");
  }
  const captions = pcm.length ? await recognize(pcm, info.seconds, language, signal) : [];
  signal.throwIfAborted();
  const filename = file.slice("uploads/".length);
  const source = { path: file, name: filename.slice(0, 100), start: 0, inPoint: start, outPoint: start + info.seconds };
  return {
    title: typeof args.title === "string" && args.title.trim() ? args.title.trim().slice(0, 110) : filename.replace(/\.[^.]+$/, "").slice(0, 110),
    aspect: aspect ?? (info.height > info.width ? "vertical" : info.width === info.height ? "square" : "wide"),
    scenes: [{ text: "", media: "", seconds: info.seconds, style: "capture" }],
    clips: [
      { ...source, id: "rush-video", kind: "visual", scale: 1, fit: aspect ? "cover" : "contain" },
      ...(info.hasAudio && pcm.length ? [{ ...source, id: "rush-audio", kind: "audio" as const, volume: 1 }] : []),
    ],
    ...(motion ? { motion: { ...motion, design: motion.design ?? "editorial" } } : {}),
    ...(args.rough_cut === true ? { roughCut: pcm.length ? reviewRush(pcm, info.seconds, captions) : visualReview(info.visualMarks) } : {}),
    captions, captionStyle: "editorial", audio: "", offset: 0, muted: false,
  };
}

export async function analyzeStudioRush(bot: BotRecord, story: StudioStory, signal: AbortSignal) {
  const source = roughSource(story);
  if (!source) throw new Error("Ouvre un montage avec un seul rush continu de 60 secondes maximum.");
  const { info, pcm } = await decodeRush(bot, source.visual.path, source.visual.inPoint, source.duration, signal, true);
  return pcm.length ? reviewRush(pcm, source.duration, story.captions ?? []) : visualReview(info.visualMarks);
}

function visualReview(points: number[]): RoughReview {
  return { cuts: [], highlights: points.map(time => ({ time, visual: true })) };
}

async function decodeRush(bot: BotRecord, file: string, start: number, length: number, signal: AbortSignal, visualAnalysis: boolean) {
  if (computerKind() !== "linux") throw new Error("Ce montage nécessite un bureau Linux pour le bot.");
  // Validate in the bot's own library before allowing the renderer to open its shared copy.
  try { closeSync(openLibraryFile(bot.id, file).fd); }
  catch { throw new Error("Ce rush est introuvable dans les fichiers de ce bot."); }
  const filename = file.slice("uploads/".length);
  const decoded = await linuxExec(bot.id, bot.userId, workspaceOf(bot.id), ["python3", "-I", "-B", "-c", template()], 60, {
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
  form.set("max_len", "76");
  form.set("split_on_word", "true");
  try {
    const response = await fetch(LOCAL_STT_URL + "/inference", {
      method: "POST", body: form, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Whisper indisponible");
    }
    const raw = await readBodyWithinLimit(response, 4_000_000);
    if (!raw) throw new Error("Réponse vide");
    return captionsFromSpeech(JSON.parse(raw), seconds);
  } catch {
    throw new Error("La transcription automatique n’a pas abouti pour ce rush. Réessaie dans un instant.");
  }
}
