// Garde-fou « préprod = prod » pour la voix serveur.
//
// Le 21/12/2026, la préprod tournait sans aucun service de voix : docker-compose.preprod.yml fixait VOICE_LOCAL à « 0 »
// et ne contenait ni Whisper, ni Piper, ni Kokoro. Sur iPhone, la dictée arrivait sans ponctuation et l'appel restait
// muet, alors que la prod (docker-compose.coolify.yml) avait toute la voix. Ce test lit les fichiers Compose tels quels
// (sans Docker, sans dépendance) et échoue si :
//   1. une adresse de voix de l'application (VOICE_*_URL) vise un service qui n'existe pas dans le même fichier ;
//   2. la préprod n'a pas la même voix que la prod (voix locale, Kokoro, Whisper rapide).
//
//   node --test scripts/intelligence/voice-parity.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (f) => readFileSync(root + f, "utf8");

/** `${NAME:-default}` → default (no .env: what a deployment gets when nothing is set); plain values unchanged. */
export const resolve = (v) => String(v ?? "").replace(/\$\{[A-Z0-9_]+(?::?-([^}]*))?\}/g, (_, d) => d ?? "").replace(/^"|"$/g, "");

/**
 * The few things this check needs from a Compose file, read line by line (top-level `services:` block, two-space
 * indentation as in this repository): each service's environment and the names it answers to (its own and its
 * network aliases).
 */
export function readCompose(text) {
  const services = new Map();
  let inServices = false, cur = null, section = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/, "");
    if (!line.trim() || /^\s*#/.test(raw)) continue;
    if (/^\S/.test(line)) { inServices = /^services:\s*$/.test(line); cur = null; continue; }
    if (!inServices) continue;
    let m;
    if ((m = /^ {2}([A-Za-z0-9_.-]+):\s*$/.exec(line))) { cur = { env: {}, names: new Set([m[1]]) }; services.set(m[1], cur); section = ""; continue; }
    if (!cur) continue;
    if ((m = /^ {4}([a-z_]+):/.exec(line))) section = m[1];
    if (section === "environment" && (m = /^ {6}([A-Z0-9_]+):\s*(.*)$/.exec(line))) cur.env[m[1]] = resolve(m[2].trim());
    if (section === "networks" && (m = /aliases:\s*\[([^\]]*)\]/.exec(line))) for (const a of m[1].split(",")) cur.names.add(a.trim().replace(/^"|"$/g, ""));
  }
  return services;
}

/** The voice an application service gets: what is switched on and where each address points. */
export function voiceOf(services, app) {
  const env = services.get(app)?.env;
  assert.ok(env, `service ${app} absent`);
  const on = (k, d = "1") => (env[k] ?? d) !== "0";
  const local = on("VOICE_LOCAL");
  return {
    local,
    kokoro: local && on("VOICE_KOKORO"),
    fastStt: (env.SKLUBOT_FAST_VOICE_STT ?? "0") === "1",
    urls: { stt: env.VOICE_STT_URL ?? "", tts: env.VOICE_TTS_URL ?? "", kokoro: env.VOICE_KOKORO_URL ?? "" },
  };
}

/** Each address that is switched on must name a service (or an alias) of the same file. */
export function deadAddresses(services, voice) {
  const known = new Set([...services.values()].flatMap((s) => [...s.names]));
  const wanted = voice.local ? [["stt", voice.urls.stt], ["tts", voice.urls.tts], ...(voice.kokoro ? [["kokoro", voice.urls.kokoro]] : [])] : [];
  return wanted.filter(([, url]) => { try { return !known.has(new URL(url).hostname); } catch { return true; } }).map(([k, url]) => `${k} → ${url || "(vide)"}`);
}

const files = { prod: ["docker-compose.coolify.yml", "sklubot"], vps: ["docker-compose.vps.yml", "sklubot"], preprod: ["docker-compose.preprod.yml", "sklubot-preprod"] };
const voices = Object.fromEntries(Object.entries(files).map(([k, [f, app]]) => { const s = readCompose(read(f)); return [k, { services: s, voice: voiceOf(s, app) }]; }));

test("every voice address of the app points to a service of the same Compose file", () => {
  for (const [k, { services, voice }] of Object.entries(voices)) assert.deepEqual(deadAddresses(services, voice), [], `${files[k][0]} : adresse de voix sans service`);
});

test("preprod has the same server voice as prod (local voice, Kokoro, fast Whisper)", () => {
  const { prod, preprod } = voices;
  assert.equal(prod.voice.local, true, "la prod a la voix locale");
  for (const k of ["local", "kokoro", "fastStt"]) assert.equal(preprod.voice[k], prod.voice[k], `préprod ≠ prod pour « ${k} »`);
});

test("the guard catches the 21/12/2026 preprod: voice off, then an address without its service", () => {
  const off = readCompose("services:\n  app:\n    environment:\n      VOICE_LOCAL: \"0\"\n");
  assert.equal(voiceOf(off, "app").local, false, "voice off is seen as off");
  const dead = readCompose([
    "services:", "  app:", "    environment:", '      VOICE_LOCAL: "1"', '      VOICE_STT_URL: "http://whisper:8080"',
    '      VOICE_TTS_URL: "${SKLUBOT_VOICE_TTS_URL:-http://piper:5000}"', '      VOICE_KOKORO: "0"',
    "  preprod-piper:", "    networks:", "      speech:", "        aliases: [piper]",
  ].join("\n"));
  assert.deepEqual(deadAddresses(dead, voiceOf(dead, "app")), ["stt → http://whisper:8080"]);
});
