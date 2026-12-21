/**
 * Mode dictée, « importer un fichier audio »: an .mp3 / .m4a / .wav / .ogg (whatever this browser can decode) becomes
 * text in the message box. The file is decoded here (Web Audio), turned into 16 kHz mono and cut in pieces of under a
 * minute, each sent once to the same speech-to-text as the microphone (POST /api/voice/transcribe). The sound itself is
 * never kept: only the words reach the box, and the user decides whether to send them.
 */
import { apiBlob, enc } from "../api";
import { t } from "../i18n";
import { encodeWav, IMPORT_MAX_SECONDS, importPieces, TARGET_RATE, toMono16k } from "./dictationPlan";

export const AUDIO_IMPORT_ACCEPT = "audio/*,.mp3,.m4a,.wav,.ogg,.oga,.opus,.webm";

type AudioCtor = typeof AudioContext;
const ctor = (): AudioCtor | null => window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext ?? null;

export async function transcribeAudioFile(botId: string, lang: string, file: Blob, progress: (done: number, total: number) => void): Promise<string> {
  const C = ctor();
  if (!C) throw new Error(t("mic.unavailable"));
  const ctx = new C();
  let mono: Float32Array;
  try {
    const audio = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error(t("dictation.import.unreadable")); });
    mono = toMono16k(Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)), audio.sampleRate);
  } finally {
    void ctx.close().catch(() => undefined);
  }
  if (mono.length / TARGET_RATE > IMPORT_MAX_SECONDS) throw new Error(t("dictation.import.tooLong", { min: IMPORT_MAX_SECONDS / 60 }));
  const pieces = importPieces(mono.length).filter(([a, b]) => b - a >= TARGET_RATE / 4);
  const words: string[] = [];
  progress(0, pieces.length);
  for (const [i, [a, b]] of pieces.entries()) {
    const wav = new Blob([encodeWav(mono.subarray(a, b)) as Uint8Array<ArrayBuffer>], { type: "audio/wav" });
    const r = await apiBlob<{ text: string }>(`/voice/transcribe?bot=${enc(botId)}&lang=${enc(lang)}`, wav);
    if (r.text?.trim()) words.push(r.text.trim());
    progress(i + 1, pieces.length);
  }
  return words.join(" ");
}
