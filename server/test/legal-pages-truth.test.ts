import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The public legal pages of the hosted service (hostedpages.ts, privacy.ts): never a hole to fill in front of a visitor,
// an honest line while the publisher's details are missing, the list of what is missing for the operator, and a privacy
// policy that says what THIS service does with the data, from its real settings.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-legal-pages-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1",
  HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test" });
const PADDLE = { PADDLE_ENV: "sandbox", PADDLE_API_KEY: "pdl_sdbx_apikey_fixture", PADDLE_WEBHOOK_SECRET: "fixture-signing-secret", PADDLE_CLIENT_TOKEN: "test_fixture",
  PADDLE_PRODUCT_ID: "pro_00000000000000000000000001", PADDLE_SUBSCRIPTION_PRODUCT_ID: "pro_00000000000000000000000002", PADDLE_SUBSCRIPTIONS: "1" };
for (const k of [...Object.keys(PADDLE), "OPENROUTER_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "BRAVE_API_KEY", "FREE_DATA_COLLECTION", "FREE_ZDR", "FREELLMAPI_ENABLED", "SMTP_HOST", "SMTP_FROM",
  "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "GOOGLE_LOGIN_CLIENT_ID", "GOOGLE_LOGIN_CLIENT_SECRET"]) delete process.env[k];

const { site } = await import("../src/routes.js");
const { db } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const hosted = await import("../src/hosted.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("operator@example.invalid", "Operator", "fixture-hash");
const settings = (f: Record<string, unknown>) => hosted.hostedSettings.save(f, owner.id);
const pageOf = async (p: string) => { const r = await site.request(p); assert.equal(r.status, 200, p); return (await r.text()).replaceAll("&#39;", "'"); };
const PAGES = ["/tarifs", "/pricing", "/cgu", "/terms", "/mentions-legales", "/legal-notice", "/confidentialite", "/privacy"];
const HOLE = /COMPL[ÉE]TER|<mark>|\bTODO\b|undefined|null/;
const FULL = { company: "Exemple SAS", legalForm: "SAS", capital: "1 000 €", address: "1 rue du Test, 75000 Paris", siret: "000 000 000", vat: "FR00000000000", director: "Camille Test",
  email: "contact@example.invalid", phone: "+33 0 00 00 00 00", host: "Hébergeur Test, 2 rue du Test", mediator: "Médiateur Test" };

test("nothing filled in: no page shows a hole, each says what is not published yet", async () => {
  for (const p of PAGES) assert.doesNotMatch(await pageOf(p), HOLE, p);
  assert.match(await pageOf("/mentions-legales"), /pas encore publiées/);
  assert.match(await pageOf("/legal-notice"), /not published yet/);
  assert.match(await pageOf("/cgu"), /Brouillon — à faire valider par un professionnel/);
  assert.match(await pageOf("/cgu"), /offres payantes ne sont pas encore ouvertes/);
  assert.match(await pageOf("/terms"), /[Pp]aid plans are not open yet/);
  assert.match(await pageOf("/confidentialite"), /pas encore publié/);
});

test("the operator's contact stands in for a missing e-mail address", async () => {
  settings({ contactUrl: "https://example.invalid/contact" });
  for (const p of ["/mentions-legales", "/cgu", "/confidentialite"]) assert.match(await pageOf(p), /href="https:\/\/example\.invalid\/contact"/, p);
  settings({ contactUrl: "" });
});

test("everything filled in: the details are there, the draft banner stays until a professional has checked", async () => {
  settings({ legal: FULL });
  const notice = await pageOf("/mentions-legales");
  for (const v of Object.values(FULL).filter((v) => v !== FULL.mediator)) assert.ok(notice.includes(v), v);
  assert.doesNotMatch(notice, /pas encore publiées/);
  const cgu = await pageOf("/cgu");
  for (const v of [FULL.company, FULL.email, FULL.mediator]) assert.ok(cgu.includes(v), v);
  assert.match(cgu, /Brouillon/);
  for (const p of PAGES) assert.doesNotMatch(await pageOf(p), HOLE, p);
  const html = await pageOf("/confidentialite");
  for (const v of [FULL.company, FULL.email, FULL.host]) assert.ok(html.includes(v), v);
  settings({ legal: Object.fromEntries(Object.keys(FULL).map((k) => [k, ""])) });
});

test("with subscriptions open, the terms say how a plan is paid, renewed and cancelled", async () => {
  Object.assign(process.env, PADDLE);
  const cgu = await pageOf("/cgu"), terms = await pageOf("/terms");
  for (const k of Object.keys(PADDLE)) delete process.env[k];
  assert.match(cgu, /Paddle/); assert.match(cgu, /renouvelle automatiquement/); assert.match(cgu, /résilier à tout moment/);
  assert.doesNotMatch(cgu, /pas encore ouvertes/);
  assert.match(terms, /renews automatically/); assert.match(terms, /cancel it at any time/);
  for (const html of [cgu, terms]) assert.doesNotMatch(html, HOLE);
  assert.doesNotMatch(await pageOf("/cgu"), /Paddle/, "no payment service, no payment clause");
});

test("the hosted privacy policy: our servers, who receives the data, how long, your rights", async () => {
  const fr = await pageOf("/confidentialite"), en = await pageOf("/privacy");
  assert.doesNotMatch(fr, /chacun héberge sur son propre serveur|tes données restent sur ce serveur/);
  assert.doesNotMatch(en, /people host on their own server|your data stays on that server/);
  assert.match(fr, /gardés sur les serveurs de ce service/); assert.match(en, /kept on this service's servers/);
  assert.match(fr, /modèle d'IA/); assert.match(fr, /CNIL/); assert.match(fr, /journal d'administration/);
  // The app stores rely on what the app does (mobile/STORE.md).
  assert.match(fr, /Supprimer mon compte/); assert.match(fr, /Appels vocaux/); assert.match(en, /Voice calls/); assert.match(fr, /Android Keystore/);
  assert.doesNotMatch(fr, /<script/i);
  // Only the services this server really uses are named.
  for (const name of ["Paddle", "OpenRouter,", "Cloudflare", "Brave", "xAI"]) assert.ok(!fr.includes(name), name);
  Object.assign(process.env, PADDLE, { OPENROUTER_API_KEY: "sk-or-fixture", TURNSTILE_SITE_KEY: "fixture", TURNSTILE_SECRET_KEY: "fixture", BRAVE_API_KEY: "fixture", XAI_API_KEY: "fixture" });
  const on = await pageOf("/confidentialite");
  for (const k of [...Object.keys(PADDLE), "OPENROUTER_API_KEY", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "BRAVE_API_KEY", "XAI_API_KEY"]) delete process.env[k];
  for (const name of ["Paddle", "OpenRouter", "Cloudflare", "Brave", "xAI"]) assert.ok(on.includes(name), name);
});

test("the hosted privacy policy names Kilo while this server lends its free model, with the warning about free models", async () => {
  const WARN = [/n'y mets rien de sensible/, /do not put anything sensitive there/];
  for (const p of ["/confidentialite", "/privacy"]) { const html = await pageOf(p); assert.ok(!html.includes("Kilo"), p); for (const w of WARN) assert.doesNotMatch(html, w); }
  // The OpenRouter settings against data collection say nothing about Kilo: they never hide its warning.
  Object.assign(process.env, { FREELLMAPI_ENABLED: "1", FREE_DATA_COLLECTION: "deny", FREE_ZDR: "1" });
  try {
    for (const [i, p] of ["/confidentialite", "/privacy"].entries()) { const html = await pageOf(p); assert.ok(html.includes("Kilo"), p); assert.match(html, WARN[i], p); }
  } finally { for (const k of ["FREELLMAPI_ENABLED", "FREE_DATA_COLLECTION", "FREE_ZDR"]) delete process.env[k]; }
});

test("the hosted privacy policy names the web search and reading services, and says where the voice goes", async () => {
  const { setReachRunner } = await import("../src/reach.js");
  const { config } = await import("../src/config.js");
  for (const p of ["/confidentialite", "/privacy"]) assert.doesNotMatch(await pageOf(p), /\bExa\b|\bJina\b/, `${p}: a tool that is not there is not named`);
  // The bots' own computers come with Agent Reach (reach.ts), which searches with Exa and reads pages through Jina.
  setReachRunner(async () => ({ code: 0, stdout: "", stderr: "", timedOut: false }));
  try { for (const p of ["/confidentialite", "/privacy"]) assert.match(await pageOf(p), /\(Exa, Jina\)/, p); }
  finally { setReachRunner(null); }
  // An outside voice service, when it is the one chosen (voice/providers.ts, voice/realtime.ts); by default the service's own.
  const fr = await pageOf("/confidentialite"), en = await pageOf("/privacy");
  for (const html of [fr, en]) for (const name of ["OpenAI", "ElevenLabs", "Fish Audio"]) assert.ok(html.includes(name), name);
  assert.match(fr, /Sinon, ta voix est traitée sur les serveurs du service/); assert.match(en, /Otherwise your voice is processed on the service's servers/);
  const was = config.voiceSttProvider;
  config.voiceSttProvider = "openai";
  try {
    assert.match(await pageOf("/confidentialite"), /choisi par défaut sur ce service/);
    assert.doesNotMatch(await pageOf("/confidentialite"), /Sinon, ta voix est traitée/);
    assert.match(await pageOf("/privacy"), /this service's default/);
  } finally { config.voiceSttProvider = was; }
  assert.match(fr, /type de navigateur/); assert.match(en, /kind of browser/);
});

test("what is missing is listed for the operator", async () => {
  const { missingLegal } = await import("../src/clientshared/legalDetails.js");
  const legal = hosted.hostedSettings.get().legal;
  assert.deepEqual(missingLegal(legal, false), ["company", "address", "siret", "director", "email", "phone", "host"]);
  assert.deepEqual(missingLegal(legal, true), ["company", "address", "siret", "director", "email", "phone", "host", "mediator"]);
  assert.deepEqual(missingLegal({ ...legal, ...FULL }, true), []);
});

test("the deletion page tells the same story as the privacy policy, in every language", async () => {
  const { DELETION_TEXT } = await import("../src/accountdeletion-text.js");
  assert.match(await pageOf("/suppression-compte"), /journal d'administration/);
  assert.match(await pageOf("/account-deletion"), /administration log/);
  for (const [loc, t] of Object.entries(DELETION_TEXT)) assert.ok(t.keptHosted && t.keptHosted !== t.kept, loc);
  process.env.HOSTED_MODE = "0";
  const own = await pageOf("/suppression-compte");
  process.env.HOSTED_MODE = "1";
  assert.match(own, /Ce qui est gardé : rien/, "a self-hosted server has no such log");
});
