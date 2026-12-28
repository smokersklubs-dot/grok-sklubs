// Tests du muse-cli avec une fausse Meta Model API : aucun appel réel, aucune clé réelle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { coutEstime, discuter, ligneCout, messageSansCle } from "./muse-cli.mjs";

const sse = (chunks, usage) => [
  ...chunks.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`),
  `data: ${JSON.stringify({ choices: [], usage })}\n\n`,
  "data: [DONE]\n\n",
].join("");

async function fausseApi(handler) {
  const recues = [];
  const serveur = createServer((req, res) => {
    let corps = "";
    req.on("data", (d) => (corps += d));
    req.on("end", () => { recues.push({ url: req.url, auth: req.headers.authorization, corps: corps ? JSON.parse(corps) : null }); handler(req, res); });
  });
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${serveur.address().port}/v1`, recues, fermer: () => serveur.close() };
}

const lancer = (args, env) => new Promise((resolve) => {
  const p = spawn(process.execPath, [new URL("./muse-cli.mjs", import.meta.url).pathname, ...args], { env: { ...process.env, ...env } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err }));
});

test("coût estimé : Wonder et Spark aux prix officiels, modèle inconnu = inconnu", () => {
  assert.equal(coutEstime("muse-wonder-1.0", { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }), 24);
  assert.equal(coutEstime("muse-wonder-1.0", { prompt_tokens: 1_000_000, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 1_000_000 } }), 0.2);
  assert.equal(coutEstime("muse-spark-1.3", { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }), 5.5);
  assert.equal(coutEstime("modele-inconnu", { prompt_tokens: 10, completion_tokens: 10 }), null);
  assert.match(ligneCout("muse-spark-1.3", { prompt_tokens: 100, completion_tokens: 50 }), /coût estimé/);
});

test("sans clé : message clair en français, repli Qwen, aucun appel", async () => {
  delete process.env.MODEL_API_KEY;
  assert.match(messageSansCle(), /dev\.meta\.ai/);
  assert.match(messageSansCle(), /Qwen local/);
  await assert.rejects(() => discuter({ messages: [{ role: "user", content: "salut" }] }), /Pas de clé/);
  const r = await lancer(["chat", "Bonjour"], { MODEL_API_KEY: "" });
  assert.equal(r.code, 1);
  assert.match(r.err, /Pas de clé Meta Model API/);
  const e = await lancer(["etat"], { MODEL_API_KEY: "" });
  assert.match(e.out, /absente/);
});

test("chat en streaming contre la fausse API : texte, effort, usage, coût, clé jamais affichée", async () => {
  const api = await fausseApi((req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(sse(["Bon", "jour Bernard"], { prompt_tokens: 12, completion_tokens: 7 }));
  });
  try {
    const r = await lancer(["chat", "--modele", "muse-wonder-1.0", "--reflexion", "pousse", "Dis bonjour"],
      { MODEL_API_KEY: "cle-de-test-fausse", MUSE_BASE_URL: api.base });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Bonjour Bernard/);
    assert.match(r.err, /Tokens : 12 en entrée, 7 en sortie/);
    assert.doesNotMatch(r.out + r.err, /cle-de-test-fausse/);
    assert.equal(api.recues[0].url, "/v1/chat/completions");
    assert.equal(api.recues[0].auth, "Bearer cle-de-test-fausse");
    assert.equal(api.recues[0].corps.model, "muse-wonder-1.0");
    assert.equal(api.recues[0].corps.reasoning_effort, "high");
    assert.equal(api.recues[0].corps.stream, true);
  } finally { api.fermer(); }
});

test("etat et modeles : connexion vérifiée sans afficher la clé, prix listés", async () => {
  const api = await fausseApi((req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"data":[]}'); });
  try {
    const e = await lancer(["etat"], { MODEL_API_KEY: "cle-de-test-fausse", MUSE_BASE_URL: api.base });
    assert.equal(e.code, 0, e.out);
    assert.match(e.out, /présente/);
    assert.match(e.out, /Connexion : OK/);
    assert.doesNotMatch(e.out, /cle-de-test-fausse/);
  } finally { api.fermer(); }
  const m = await lancer(["modeles"], {});
  assert.match(m.out, /muse-wonder-1\.0/);
  assert.match(m.out, /entrée 4 \$/);
});

test("erreurs en français : clé refusée, modèle introuvable, quota", async () => {
  for (const [status, motif] of [[401, /Clé refusée/], [404, /introuvable/], [429, /Trop de demandes/]]) {
    const api = await fausseApi((req, res) => { res.writeHead(status); res.end('{"error":"detail"}'); });
    try {
      const r = await lancer(["chat", "salut"], { MODEL_API_KEY: "cle-de-test-fausse", MUSE_BASE_URL: api.base });
      assert.equal(r.code, 1);
      assert.match(r.err, motif);
    } finally { api.fermer(); }
  }
});
