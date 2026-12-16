// Feed this file to Node over stdin inside the private preprod service only. See docker-compose.preprod.voice.yml.
// Synthetic speech only. No account, microphone, task submission, desktop input or persisted audio.
import { execFileSync } from "node:child_process";

const profile = {
  SKLUBOT_PREPROD_VOICE: "1", SKLUBOT_FAST_VOICE_STT: "1",
  SKLUBOT_FAST_COMPUTER_OBSERVATION: "1", SKLUBOT_LIVE_TEXT: "1",
  MAX_DESKTOPS: "0", OPEN_SIGNUP: "0", SKLUBOT_REALTIME_INTERNAL: "0",
  VOICE_LOCAL: "1", VOICE_STT_PROVIDER: "whisper-cpp", VOICE_TTS_PROVIDER: "piper",
  VOICE_STT_URL: "http://whisper:8080", VOICE_TTS_URL: "http://piper:5000",
  VOICE_POCKET: "0", VOICE_OMNIVOICE: "0", VOICE_KOKORO: "0",
};
const ensure = (ok, step) => { if (!ok) throw Error(step); };
export function requireProfile(env) {
  for (const [k,v] of Object.entries(profile)) ensure(env[k] === v, "profile:" + k);
}

// The bundled Python Piper writes canonical mono, signed PCM16 WAV. Feed a short
// utterance at the existing microphone sample rate through the same VAD and WAV writer.
function utterance(bytes, { Vad, wavOf }) {
  const b = Buffer.from(bytes);
  ensure(b.length >= 46 && b.length <= 512000 && b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 16) === "WAVEfmt " && b.readUInt32LE(16) === 16 &&
    b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1 && b.readUInt16LE(34) === 16 &&
    b.toString("ascii", 36, 40) === "data" && b.readUInt32LE(40) === b.length - 44 && !(b.length % 2), "piper-wav");
  const rate = b.readUInt32LE(24), n = (b.length - 44) / 2;
  ensure(rate >= 16000 && rate <= 48000 && n <= rate * 5, "piper-rate");
  const pcm = new Int16Array(Math.floor(n * 16000 / rate) + 16000);
  for (let i = 0; i < pcm.length - 16000; i++) pcm[i] = b.readInt16LE(44 + Math.floor(i * rate / 16000) * 2);
  const events = new Vad().push(pcm).filter(e => e.type === "end");
  ensure(events.length === 1, "voice-activity");
  return wavOf(events[0].audio);
}

export async function probe({ env, expected, languages, codec, whisperFields, request = fetch }) {
  requireProfile(env);
  ensure(/^[0-9a-f]{40}$/i.test(expected), "expected-commit");
  ensure(["fra", "eng"].every(x => languages.includes(x)), "ocr-languages");
  const call = async (label, url, init = {}) => {
    try {
      const r = await request(url, { ...init, redirect: "error", credentials: "omit", signal: AbortSignal.timeout(30000) });
      ensure(r.status === 200, label);
      return label === "piper" ? await r.arrayBuffer() : await r.json();
    } catch { throw Error(label); }
  };
  const health = await call("health", "http://127.0.0.1:3000/api/health");
  ensure(health?.ok === true && health.status === "ok" && health.commit === expected, "health-or-commit");
  const samples = [];
  for (const [kind, text] of [["command", "Bonjour, ouvre le projet."], ["stop", "Arrête !"]]) {
    const start = performance.now();
    const wav = await call("piper", profile.VOICE_TTS_URL + "/synthesize", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ voice: "fr_FR-siwis-medium", text }),
    });
    const synthesized = performance.now();
    const form = new FormData(), audio = utterance(wav, codec);
    const fields = whisperFields(audio, "fr", true, true, env.SKLUBOT_FAST_VOICE_STT === "1");
    ensure(Number(fields.audio_ctx) > 0, "speech-context");
    for (const [k,v] of Object.entries(fields)) form.set(k, v);
    form.set("file", new Blob([audio], { type: "audio/wav" }), "audio.wav");
    const transcribing = performance.now();
    const reply = await call("whisper", profile.VOICE_STT_URL + "/inference", { method: "POST", body: form });
    const said = typeof reply?.text === "string" ? reply.text.trim() : "";
    const normalized = said.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}]+/gu, " ").trim().toLowerCase();
    ensure(kind === "stop" ? normalized === "arrete" : /^(bonjour )?ouvre le projet$/.test(normalized), "recognition:" + kind);
    samples.push({ kind, ttsMs: Math.round(synthesized - start), sttMs: Math.round(performance.now() - transcribing) });
  }
  return { scope: "synthetic speech, no device control", commit: expected, samples };
}

if (process.argv[1] === "-") {
  try {
    requireProfile(process.env);
    const languages = execFileSync("/usr/bin/tesseract", ["--list-langs"], { encoding: "utf8", timeout: 5000 }).split(/\s+/);
    const codec = await import("./server/dist/voice/vad.js");
    const { whisperFields } = await import("./server/dist/voice/whisper-context.js");
    console.log(JSON.stringify(await probe({ env: process.env, expected: process.argv[2], languages, codec, whisperFields })));
  } catch (e) {
    // Don't print provider bodies, stack traces, voice transcripts or environment values.
    const reason = /^(profile:[A-Z_]+|expected-commit|ocr-languages|health(-or-commit)?|piper(-wav|-rate)?|voice-activity|speech-context|whisper|recognition:(stop|command))$/.test(e?.message) ? e.message : "runtime";
    console.error("Preprod speech check failed: " + reason);
    process.exitCode = 1;
  }
}
