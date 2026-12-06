import { closeSync, readFileSync } from "node:fs";
import type { BuiltinTool } from "./agent/tools.js";
import { computerKind, openLibraryFile, workspaceOf } from "./computer.js";
import { linuxExec } from "./linux.js";

const python = "/opt/sklubot/audio-tools/bin/python";
const script = readFileSync(new URL("../templates/moneyprinter/rhythm.py", import.meta.url), "utf8");
const supported = /^(uploads|audio)\/([^/\\\x00-\x1f]{1,180}\.(?:wav|mp3|m4a|aac|ogg|flac|opus|mp4|mov|webm))$/i;

export const studioRhythmTool: BuiltinTool = {
  spec: {
    name: "video_studio_audio_rhythm",
    description: "Analyze a user-owned audio upload or the audio in a rush with local librosa. Returns approximate tempo, beat positions and sound attacks which can guide edits in the Studio. Timestamps are in the source file, including the requested start offset. No edit is saved by this tool.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "Exact uploads/ or audio/ path already present in this bot's library." },
        start_seconds: { type: "number", minimum: 0 },
        duration_seconds: { type: "number", minimum: 3, maximum: 60, description: "Analyzes up to 60 seconds by default." },
      },
      required: ["file"],
    },
  },
  group: "pages",
  activity: "filming",
  label: "Analyser le rythme du son",
  run: async (args, context) => {
    if ((context.origin && context.origin !== "user") || context.bot.userId !== context.user.id)
      return { isError: true, content: "L’analyse doit être demandée par le propriétaire du bot." };
    if (computerKind() !== "linux") return { isError: true, content: "Cette analyse nécessite un bureau Linux pour le bot." };
    const file = typeof args.file === "string" ? args.file.replace(/^(?:~|\/root)\/files\//, "") : "";
    const match = supported.exec(file);
    const start = args.start_seconds ?? 0;
    const length = args.duration_seconds ?? 60;
    if (!match || typeof start !== "number" || !Number.isFinite(start) || start < 0 || start >= 86_400 ||
      typeof length !== "number" || !Number.isFinite(length) || length < 3 || length > 60 || start + length > 86_400)
      return { isError: true, content: "Choisis un fichier audio ou vidéo dans ce bot et un passage de 3 à 60 secondes." };
    try {
      closeSync(openLibraryFile(context.bot.id, file).fd);
    } catch {
      return { isError: true, content: "Ce média est introuvable dans la bibliothèque de ce bot." };
    }
    const result = await linuxExec(context.bot.id, context.user.id, workspaceOf(context.bot.id),
      [python, "-I", "-B", "-c", script], 110, {
        input: JSON.stringify({ bot: context.bot.id, folder: match[1], filename: match[2], start, length }),
        signal: context.signal, maxBytes: 16_384,
      });
    if (result.code !== 0) {
      const unavailable = /librosa|audio-tools/.test(result.stderr);
      const content = unavailable
        ? "Le moteur d’analyse audio est indisponible sur ce bureau Linux."
        : "Le studio n’a pas pu lire une piste audio d’au moins trois secondes dans ce passage.";
      return { isError: true, content };
    }
    const report = JSON.parse(result.stdout) as { bpm: number | null; beats: number[]; onsets: number[] };
    const summary = report.bpm ? `Tempo estimé à ${report.bpm} BPM` : "Aucun tempo régulier détecté";
    return { summary, content: JSON.stringify(report) };
  },
};