import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Voix Ollobu (server/src/voice/ollobu.ts) : le moteur vocal natif et gratuit devient le parcours
 * par défaut de la dictée et de l'appel. Faux serveur Ollobu local (jeton X-Voix-Jeton, isolation
 * X-Ollobu-Client, consentement 403, /dictee, /appel, /sante) + faux whisper.cpp/Piper pour le
 * repli propre quand le serveur vocal est absent. Aucun fournisseur payant, aucun budget.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-ollobu-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-0123456789";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const k of ["OPENAI_API_KEY", "HOSTED_MODE", "VOICE_LOCAL", "VOICE_STT_PROVIDER", "VOICE_TTS_PROVIDER", "VOICE_KOKORO_URL"]) delete process.env[k];

const TOKEN = "jeton-test-ollobu";
const seen: { url: string; client: string; jeton: string }[] = [];
const consented = new Set<string>();
let nativeReply: "exact" | "prefix" | "empty" | "transcript-only" | "mismatch" = "exact";
let paidHits = 0;
function wav(seconds: number): Buffer {
  const n = Math.round(seconds * 16000);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + n * 2, 4); h.write("WAVE", 8); h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n * 2, 40);
  return Buffer.concat([h, Buffer.alloc(n * 2)]);
}
const fake = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString("utf8");
  const client = String(req.headers["x-ollobu-client"] ?? "");
  seen.push({ url: req.url!, client, jeton: String(req.headers["x-voix-jeton"] ?? "") });
  res.setHeader("content-type", "application/json");
  // Repli local gratuit (whisper.cpp / Piper) sur le même faux serveur.
  if (req.url === "/inference") { res.end(JSON.stringify({ text: "repli local" })); return; }
  if (req.url === "/synthesize") { res.setHeader("content-type", "audio/wav"); res.end(wav(0.3)); return; }
  // An entirely local fixture: detect even an attempted paid fallback without network or a real key.
  if (req.url === "/v1/tts") { paidHits++; res.setHeader("content-type", "audio/wav"); res.end(wav(0.4)); return; }
  if (req.headers["x-voix-jeton"] !== TOKEN) { res.statusCode = 401; res.end(JSON.stringify({ erreur: "jeton" })); return; }
  let json: any = {}; try { json = JSON.parse(body || "{}"); } catch { /* */ }
  if (req.url === "/sante") { res.end(JSON.stringify({ ok: true })); return; }
  if (req.url === "/consentement") { if (json.accord) consented.add(client); else consented.delete(client); res.end(JSON.stringify({ ok: true })); return; }
  if (req.url === "/dictee" || req.url === "/appel") {
    if (!consented.has(client)) { res.statusCode = 403; res.end(JSON.stringify({ erreur: "consentement" })); return; }
    if (req.url === "/dictee") { res.end(JSON.stringify({ texte: "bonjour Ollobu" })); return; }
    const input = json.texte ?? "phrase dite";
    const answer = nativeReply === "prefix" ? input.slice(0, 75) + " et un montant inventé"
      : nativeReply === "empty" || nativeReply === "transcript-only" ? ""
      : nativeReply === "mismatch" ? "Une autre réponse" : json.texte ?? "réponse du compagnon";
    res.end(JSON.stringify({ texte: nativeReply === "empty" ? "" : input, reponse: answer, audio_base64: wav(0.2).toString("base64") }));
    return;
  }
  res.statusCode = 404; res.end("{}");
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const FAKE = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
process.env.OLLOBU_VOICE_URL = FAKE;
process.env.OLLOBU_VOICE_TOKEN = TOKEN;
process.env.VOICE_STT_URL = FAKE;
process.env.VOICE_TTS_URL = FAKE;
process.env.FISH_AUDIO_URL = FAKE;
after(() => { fake.closeAllConnections(); fake.close(); });

const { api } = await import("../src/routes.js");
const { users, bots } = await import("../src/store.js");
const { botVoices } = await import("../src/voice/botvoice.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { voiceStatus, sttFor, ttsFor, saveVoiceSettings } = await import("../src/voice/providers.js");
const { voiceBudgetBlock } = await import("../src/voice/budget.js");

let n = 0;
function account() {
  const u = users.create(`ollobu${++n}@example.com`, `O${n}`, hashPassword("password123"), "fr");
  return { user: u, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` };
}
async function call(cookie: string, method: string, url: string, body?: unknown, type = "application/json") {
  const res = await api.request(url, { method, headers: { cookie, "content-type": type }, ...(body !== undefined ? { body: body as BodyInit } : {}) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}
const dictee = (cookie: string) => call(cookie, "POST", "/voice/transcribe?lang=fr-FR", new Uint8Array(wav(1)), "audio/wav");
const dicteeHits = () => seen.filter((x) => x.url === "/dictee").length;

test("réglage Voix Ollobu : adresse de l'opérateur, jeton jamais renvoyé, état clair", async () => {
  const { cookie } = account();
  const r = await call(cookie, "GET", "/voice/ollobu");
  assert.equal(r.status, 200);
  assert.equal(r.json.ollobu.configured, true);
  assert.equal(r.json.ollobu.source, "serveur");
  assert.equal(r.json.ollobu.hasToken, true);
  assert.equal(r.json.ollobu.consent, false);
  assert.ok(!JSON.stringify(r.json).includes(TOKEN), "le jeton ne doit jamais revenir à l'écran");
  const sante = await call(cookie, "GET", "/voice/ollobu/sante");
  assert.equal(sante.json.ok, true);
  assert.match(sante.json.message, /connecté/);
});

test("aucun audio sans accord : dictée refusée en français (403), rien n'est envoyé", async () => {
  const { cookie, user } = account();
  const before = dicteeHits();
  const r = await dictee(cookie);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "ollobu_consentement");
  assert.match(r.json.error, /accord est nécessaire/);
  assert.equal(dicteeHits(), before, "aucun envoi audio avant l'accord");
  assert.equal(voiceStatus(user.id).ollobu?.consent, false);
});

test("accord donné : dictée et appel passent par Ollobu, statut natif gratuit, aucun budget", async () => {
  const { cookie, user } = account();
  const c = await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: true }));
  assert.equal(c.status, 200);
  assert.equal(c.json.ollobu.consent, true);
  const st = voiceStatus(user.id);
  assert.equal(st.mode, "server");
  assert.equal(st.stt, "ollobu");
  assert.equal(st.tts, "ollobu");
  assert.equal(st.dictation, true);
  const d = await dictee(cookie);
  assert.equal(d.status, 200);
  assert.equal(d.json.text, "bonjour Ollobu");
  const a = await call(cookie, "POST", "/voice/ollobu/appel", JSON.stringify({ texte: "Bonjour, on avance ?" }));
  assert.equal(a.status, 200);
  assert.equal(a.json.reponse, "Bonjour, on avance ?");
  assert.ok(a.json.audio_base64, "l'audio de la réponse est transmis");
  // Isolation par client + jeton en en-tête, jamais dans le corps.
  const hits = seen.filter((x) => x.url === "/dictee" || x.url === "/appel");
  assert.ok(hits.length >= 2 && hits.every((x) => x.jeton === TOKEN && x.client.startsWith("sklubot-")));
  // Même avec un ancien fournisseur payant choisi, Ollobu consenti = parcours gratuit sans budget.
  saveVoiceSettings(user.id, { stt: { provider: "fish" }, tts: { provider: "fish" } });
  assert.equal(voiceBudgetBlock(user.id), null);
  const tts = ttsFor(user.id);
  assert.ok(tts);
  const audio = await tts!("Bonjour, on avance ?");
  assert.equal(audio.toString("latin1", 0, 4), "RIFF");
});

test("jeton refusé (401) : erreur française claire, pas de repli payant silencieux", async () => {
  const { cookie } = account();
  await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: true }));
  process.env.OLLOBU_VOICE_TOKEN = "mauvais-jeton";
  try {
    const d = await dictee(cookie);
    assert.equal(d.status, 401);
    assert.equal(d.json.code, "ollobu_jeton_refuse");
    assert.match(d.json.error, /refusé le jeton/);
  } finally { process.env.OLLOBU_VOICE_TOKEN = TOKEN; }
});

test("serveur vocal absent : repli propre sur la voix locale gratuite, conversation continue", async () => {
  const { user } = account();
  const { ollobuConsent } = await import("../src/voice/ollobu.js");
  await ollobuConsent(user.id, true);
  process.env.OLLOBU_VOICE_URL = "http://127.0.0.1:9";
  try {
    const stt = sttFor(user.id, "fr-FR");
    assert.ok(stt);
    assert.equal(await stt!(wav(1)), "repli local");
    const tts = ttsFor(user.id);
    assert.ok(tts);
    const audio = await tts!("Bonjour");
    assert.equal(audio.toString("latin1", 0, 4), "RIFF");
  } finally { process.env.OLLOBU_VOICE_URL = FAKE; }
});

test("consentement révocable : après retrait, plus aucun envoi audio", async () => {
  const { cookie } = account();
  await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: true }));
  assert.equal((await dictee(cookie)).status, 200);
  const r = await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: false }));
  assert.equal(r.json.ollobu.consent, false);
  const before = dicteeHits();
  const d = await dictee(cookie);
  assert.equal(d.status, 403);
  assert.equal(dicteeHits(), before);
});

test("adresse invalide refusée en français ; jeton du compte scellé, jamais renvoyé", async () => {
  const { cookie } = account();
  const bad = await call(cookie, "PUT", "/voice/ollobu", JSON.stringify({ url: "pas-une-adresse" }));
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /pas valable/);
  const ok = await call(cookie, "PUT", "/voice/ollobu", JSON.stringify({ url: "https://voix.exemple.fr", token: "jeton-du-compte" }));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ollobu.source, "compte");
  assert.ok(!JSON.stringify(ok.json).includes("jeton-du-compte"));
  const back = await call(cookie, "PUT", "/voice/ollobu", JSON.stringify({ url: "" }));
  assert.equal(back.json.ollobu.source, "serveur");
});


test("Ollobu read-aloud must not accept a matching prefix with a changed ending, nor unverified spoken text", async () => {
  const { user, cookie } = account();
  await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: true }));
  try {
    const phrase = "Voici une phrase suffisamment longue qui doit être lue telle quelle, sans retirer le montant correct de 42 euros.";
    nativeReply = "prefix";
    assert.deepEqual(await ttsFor(user.id)!(phrase), wav(0.3));
    nativeReply = "empty";
    assert.deepEqual(await ttsFor(user.id)!("Texte exact"), wav(0.3));
    nativeReply = "transcript-only";
    assert.deepEqual(await ttsFor(user.id)!("Texte exact"), wav(0.3));
    nativeReply = "exact";
    assert.deepEqual(await ttsFor(user.id)!(phrase), wav(0.2));
  } finally { nativeReply = "exact"; }
});

test("Ollobu native voice never silently falls back to a paid bot voice even with Piper as the account default", async () => {
  const { user, cookie } = account();
  await call(cookie, "POST", "/voice/ollobu/consentement", JSON.stringify({ accord: true }));
  saveVoiceSettings(user.id, { tts: { provider: "piper" }, fishKey: "only-synthetic-fish-key" });
  const bot = bots.create(user.id, { name: "Fixture" });
  botVoices.set(bot.id, { provider: "fish", voiceId: "fixture_voice" });
  const before = paidHits;
  try {
    nativeReply = "mismatch";
    await assert.rejects(ttsFor(user.id, { botId: bot.id })!("Texte exact"), /audio/i);
    assert.equal(paidHits, before);
  } finally { nativeReply = "exact"; }
});
