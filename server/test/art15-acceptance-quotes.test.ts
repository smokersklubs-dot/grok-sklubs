import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

/**
 * ART-15 — recette automatique du scénario « devis packaging » du propriétaire, de bout en bout, avec des données
 * fictives et un modèle SCRIPTÉ (aucun appel payant, aucun réseau). Tout passe par les vraies routes, le vrai moteur
 * (agent/engine.ts via POST /bots/:id/messages) et le vrai fichier SQLite :
 *   1. génération depuis le chat : le modèle appelle artifact_create (mini-app de devis qui utilise window.sklubot.records) ;
 *   2. données : 3 clients et 4 devis (coût, transport, marge, prix calculés ici) dans les enregistrements personnels ;
 *   3. redémarrage : la phase « after » tourne dans un AUTRE processus sur le même dossier de données ;
 *   4. modification depuis le chat : le modèle appelle artifact_update ; nouvelle version, données inchangées ;
 *   5. partage : un second compte de l'espace de travail, lecteur puis éditeur, sur les données partagées ;
 *   6. révocation : l'invité reçoit 404 partout ;
 *   7. restauration de la première version : données intactes ;
 *   8. export : le code, sans aucune valeur enregistrée.
 * À chaque étape, un compte étranger reçoit 404 sur les routes de l'étape.
 * Limites : modèle scripté (pas de jugement d'un vrai modèle), pas de navigateur ni d'appareil réel.
 */
const origin = "https://bots.example.test";
const phase = process.env.ART15_PHASE;
const MARK_V1 = "Devis packaging (fictif)";
const MARK_V2 = "Devis packaging v2 (fictif)";
const APP_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Devis</title></head><body>
<h1>${MARK_V1}</h1><table id="devis"></table>
<script>
(async () => {
  const devis = window.sklubot.records('quotes', 'personal');
  const clients = window.sklubot.records('clients', 'personal');
  const { records } = await devis.list({ limit: 100 });
  const noms = new Map((await clients.list({ limit: 100 })).records.map((c) => [c.id, c.value.name]));
  document.getElementById('devis').innerHTML = records.map((r) => '<tr><td>' + noms.get(r.value.client) + '</td><td>' + r.value.price + '</td></tr>').join('');
})();
</script></body></html>`;

/** Devis fictif : coût = quantité × prix unitaire + transport ; prix = coût × (1 + marge), arrondi au centime. */
function quote(client: string, qty: number, unit: number, transport: number, margin: number) {
  const cost = Math.round((qty * unit + transport) * 100) / 100;
  return { client, qty, unit, transport, margin, cost, price: Math.round(cost * (1 + margin) * 100) / 100 };
}
const CLIENTS = [
  { id: "alpha", value: { name: "Client Alpha (fictif)", city: "Lyon" } },
  { id: "beta", value: { name: "Client Bêta (fictif)", city: "Nantes" } },
  { id: "gamma", value: { name: "Client Gamma (fictif)", city: "Lille" } },
];
const QUOTES = [
  { id: "d1", value: quote("alpha", 500, 0.42, 35, 0.3) },
  { id: "d2", value: quote("beta", 2000, 0.31, 60, 0.25) },
  { id: "d3", value: quote("gamma", 120, 1.1, 18, 0.4) },
  { id: "d4", value: quote("alpha", 1000, 0.4, 40, 0.3) },
];

async function runPhase() {
  // Chaque phase travaille uniquement dans le dossier temporaire donné par le test, jamais dans la base du dépôt.
  const dataDir = process.env.ART15_DATA_DIR;
  if (!dataDir || !path.resolve(dataDir).startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error("ART15_DATA_DIR must be a temporary folder");
  process.env.DATA_DIR = dataDir;
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
  process.env.NO_SCHEDULER = "1";
  process.env.COMPUTER = "browser";
  process.env.PUBLIC_URL = origin;
  process.env.EMAIL_VERIFICATION = "0";
  process.env.DEFAULT_MODEL = "script:script-1";
  for (const k of ["HOSTED_MODE", "PAGES_ORIGIN", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

  // Le modèle scripté : sur la demande de création, il appelle artifact_create ; sur la demande de modification, il
  // retrouve le nom de l'application dans l'historique de la conversation (relu depuis SQLite après le redémarrage) et
  // appelle artifact_update ; après le résultat d'un outil, il répond par un texte final.
  const { registerProvider } = await import("../src/llm/index.js");
  const calls: { tool?: string; result?: string; sawName?: string; offered: string[] }[] = [];
  let finals = 0;
  const reply = (req: TurnRequest, content: TurnResult["content"], stop: TurnResult["stopReason"]): TurnResult =>
    ({ content, stopReason: stop, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 }, model: req.model });
  const scripted: LlmProvider = {
    id: "script", label: "Scripted", models: ["script-1"], available: () => true,
    async runTurn(req) {
      const last = req.messages[req.messages.length - 1];
      const result = last?.content.find((b) => b.type === "tool_result");
      if (result && result.type === "tool_result") {
        calls.push({ result: JSON.stringify(result.content), offered: [] });
        finals++;
        return reply(req, [{ type: "text", text: "C'est fait." }], "end");
      }
      const said = JSON.stringify(last?.content ?? "");
      const offered = req.tools.map((t) => t.name);
      if (said.includes("ART15-CREER")) {
        calls.push({ tool: "artifact_create", offered });
        return reply(req, [{ type: "tool_use", id: "tu-create-1", name: "artifact_create", input: { title: "Devis packaging (fictif)", html: APP_HTML } }], "tool_use");
      }
      if (said.includes("ART15-MODIFIER")) {
        const history = JSON.stringify(req.messages);
        const name = /artifact-[A-Za-z0-9_-]{8,60}/.exec(history)?.[0];
        calls.push({ tool: "artifact_update", sawName: name, offered });
        if (!name) return reply(req, [{ type: "text", text: "Je ne retrouve pas l'application." }], "end");
        return reply(req, [{ type: "tool_use", id: "tu-update-1", name: "artifact_update", input: { name, changes: [{ path: "index.html", edits: [{ find: `<h1>${MARK_V1}</h1>`, replace: `<h1>${MARK_V2}</h1><p>Total des devis affiché</p>` }] }] } }], "tool_use");
      }
      return reply(req, [{ type: "text", text: "ok" }], "end");
    },
  };
  registerProvider(scripted);

  const { api } = await import("../src/routes.js");
  const { bots, users, pages } = await import("../src/store.js");
  const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
  const { q } = await import("../src/db.js");
  const { workspaces } = await import("../src/workspaces.js");
  const { initComputer } = await import("../src/computer.js");
  await initComputer();
  const call = async (cookie: string, url: string, method = "GET", data?: unknown) => {
    const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
    const text = await r.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON (tar export) */ }
    return { status: r.status, json, text };
  };
  const ok = (r: { status: number; text: string }, expected = 200) => { assert.equal(r.status, expected, r.text.slice(0, 300)); return r; };
  const until = async (what: string, cond: () => boolean) => {
    for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(cond(), `timed out waiting for: ${what}`);
  };
  const out = (o: unknown) => process.stdout.write("\nRESULT " + JSON.stringify(o) + "\n");
  const cookieOf = (id: string) => `${SESSION_COOKIE}=${createSession(id).token}`;

  /** Toutes les routes d'une étape, pour un compte étranger : toujours 404 (jamais 403, qui révélerait l'existence). */
  const strangerSeesNothing = async (cookie: string, token: string, botId: string, step: string, versionId?: number) => {
    const P = `/pages/${token}/records/personal`, S = `/pages/${token}/records/shared`;
    const probes: [string, string, unknown?][] = [
      ["GET", P], ["GET", `${P}/quotes`], ["GET", `${P}/clients/alpha`], ["GET", `${P}/_export`], ["GET", `${S}/quotes`],
      ["POST", `${P}/quotes`, { value: { price: 1 } }], ["POST", `${S}/quotes`, { value: { price: 1 } }],
      ["GET", `/pages/${token}/collaboration`], ["POST", `/pages/${token}/collaboration`, { userId: "x", role: "editor" }],
      ["GET", `/pages/${token}/versions`], ["GET", `/pages/${token}/export`], ["GET", `/pages/${token}/data/personal`],
    ];
    if (versionId) probes.push(["POST", `/pages/${token}/versions/${versionId}/restore`, {}]);
    const statuses: string[] = [];
    for (const [m, url, data] of probes) {
      const r = await call(cookie, url, m, data);
      if (r.status !== 404) statuses.push(`${step}: ${m} ${url} → ${r.status}`);
    }
    // Le chat du bot du propriétaire n'est pas accessible non plus.
    const msg = await call(cookie, `/bots/${botId}/messages`, "POST", { text: "ART15-MODIFIER", clientKey: `strng${step}`.padEnd(10, "0").slice(0, 16) });
    if (msg.status !== 404) statuses.push(`${step}: POST /bots/:id/messages → ${msg.status}`);
    assert.deepEqual(statuses, [], "a stranger gets 404 on every route of the step");
    return true;
  };

  if (phase === "create") {
    const owner = users.create("owner@example.test", "Propriétaire", "unused-test-hash", "fr");
    const bot = bots.create(owner.id, { name: "Devis" });
    const guest = users.create("guest@example.test", "Invité", "unused-test-hash", "fr");
    bots.create(guest.id, { name: "Invité" });
    const stranger = users.create("stranger@example.test", "Étranger", "unused-test-hash", "fr");
    bots.create(stranger.id, { name: "Étranger" });
    const ownerCookie = cookieOf(owner.id), strangerCookie = cookieOf(stranger.id);

    // 1. Génération depuis le chat : un message ordinaire, le moteur appelle le modèle, le modèle appelle artifact_create.
    ok(await call(ownerCookie, `/bots/${bot.id}/messages`, "POST", { text: "ART15-CREER Fais-moi une petite application de devis packaging.", clientKey: "art15create1" }));
    await until("the artifact exists and the turn ended", () => finals >= 1 && pages.list(owner.id, origin).some((p) => p.botId === bot.id && p.path.startsWith("artifacts/")));
    const created = calls.find((c) => c.tool === "artifact_create")!;
    assert.ok(created.offered.includes("artifact_create"), "the engine offered artifact_create to the model");
    assert.match(calls.find((c) => c.result)!.result!, /Artifact name: artifact-/, "the tool's own result went back to the model");
    const page = pages.list(owner.id, origin).find((p) => p.botId === bot.id && p.path.startsWith("artifacts/"))!;
    const token = page.token;
    const versions = ok(await call(ownerCookie, `/pages/${token}/versions`)).json;
    assert.equal(versions.versions.length, 1, "one version after creation");
    assert.equal(versions.artifact, true);
    const firstVersion = versions.versions[0].id as number;
    const source = ok(await call(ownerCookie, `/pages/${token}/export`)).text;
    assert.ok(source.includes(MARK_V1) && source.includes("window.sklubot.records('quotes'"), "the app the model wrote is what was saved");
    await strangerSeesNothing(strangerCookie, token, bot.id, "1", firstVersion);

    // 2. Données : 3 clients et 4 devis, créés par les routes que window.sklubot.records appelle.
    const P = `/pages/${token}/records/personal`;
    for (const c of CLIENTS) assert.equal(ok(await call(ownerCookie, `${P}/clients`, "POST", c), 201).json.revision, 1);
    for (const d of QUOTES) ok(await call(ownerCookie, `${P}/quotes`, "POST", d), 201);
    assert.equal(ok(await call(ownerCookie, `${P}/quotes?limit=100`)).json.total, 4);
    await strangerSeesNothing(strangerCookie, token, bot.id, "2", firstVersion);

    out({ token, botId: bot.id, ownerId: owner.id, guestId: guest.id, strangerId: stranger.id, firstVersion, name: page.path.split("/").pop()!.replace(/\.html$/, "") });
  } else {
    const prev = JSON.parse(process.env.ART15_PREV!);
    const { token, botId, firstVersion } = prev;
    const ownerCookie = cookieOf(prev.ownerId), guestCookie = cookieOf(prev.guestId), strangerCookie = cookieOf(prev.strangerId);
    const P = `/pages/${token}/records/personal`, S = `/pages/${token}/records/shared`;
    const snapshot = async () => {
      const clients = ok(await call(ownerCookie, `${P}/clients?limit=100&order=created&dir=asc`)).json.records.map((r: any) => ({ id: r.id, value: r.value }));
      const quotes = ok(await call(ownerCookie, `${P}/quotes?limit=100&order=created&dir=asc`)).json.records.map((r: any) => ({ id: r.id, value: r.value }));
      return { clients, quotes };
    };

    // 3. Après le redémarrage (autre processus, même SQLite) : tout est retrouvé.
    const afterRestart = await snapshot();
    assert.deepEqual(afterRestart, { clients: CLIENTS, quotes: QUOTES }, "every record is found after the restart");
    await strangerSeesNothing(strangerCookie, token, botId, "3", firstVersion);

    // 4. Modification depuis le chat : le modèle retrouve l'application dans l'historique et appelle artifact_update.
    ok(await call(ownerCookie, `/bots/${botId}/messages`, "POST", { text: "ART15-MODIFIER Ajoute le total des devis en haut.", clientKey: "art15update1" }));
    const versionsCount = async () => ok(await call(ownerCookie, `/pages/${token}/versions`)).json.versions.length as number;
    let count = 1;
    for (let i = 0; i < 400 && (count < 2 || finals < 1); i++) { await new Promise((r) => setTimeout(r, 50)); count = await versionsCount(); }
    const update = calls.find((c) => c.tool === "artifact_update");
    assert.ok(update, "the model was asked to modify");
    assert.equal(update!.sawName, prev.name, "the model found the app's name in the conversation reloaded after the restart");
    assert.doesNotMatch(calls.find((c) => c.result)?.result ?? "", /Nothing was changed/, "artifact_update applied");
    assert.equal(count, 2, "a new version exists");
    const v2 = ok(await call(ownerCookie, `/pages/${token}/export`)).text;
    assert.ok(v2.includes(MARK_V2) && v2.includes("Total des devis"), "the modified app is the current version");
    assert.deepEqual(await snapshot(), afterRestart, "modifying the app's code does not touch its data");
    const secondVersion = ok(await call(ownerCookie, `/pages/${token}/versions`)).json.versions[0].id as number;
    assert.notEqual(secondVersion, firstVersion);
    await strangerSeesNothing(strangerCookie, token, botId, "4", firstVersion);

    // 5. Partage : l'invité rejoint l'espace de travail du propriétaire ; lecteur, puis éditeur.
    ok(await call(ownerCookie, `${S}/quotes`, "POST", { id: "modele", value: quote("alpha", 1000, 0.4, 40, 0.3) }), 201);
    assert.equal((await call(ownerCookie, `/pages/${token}/collaboration`, "POST", { userId: prev.guestId, role: "viewer" })).status !== 200, true, "no grant outside the owner's workspace");
    const ws = workspaces.create(prev.ownerId, "Atelier devis (fictif)");
    q.run("INSERT INTO workspace_members(workspace_id,user_id,role,created_at) VALUES (?,?,'member',?)", ws.id, prev.guestId, Date.now());
    ok(await call(ownerCookie, `/pages/${token}/collaboration`, "POST", { userId: prev.guestId, role: "viewer" }));
    const sharedQuote = ok(await call(guestCookie, `${S}/quotes/modele`)).json;
    assert.equal(sharedQuote.value.price, quote("alpha", 1000, 0.4, 40, 0.3).price, "the viewer reads shared records");
    ok(await call(guestCookie, `${S}/quotes`, "POST", { value: { price: 1 } }), 403);
    ok(await call(guestCookie, `${S}/quotes/modele`, "PUT", { value: { price: 1 }, revision: 1 }), 403);
    assert.equal(ok(await call(guestCookie, `${P}/quotes`)).json.total, 0, "the owner's personal quotes are never the guest's");
    ok(await call(ownerCookie, `/pages/${token}/collaboration`, "POST", { userId: prev.guestId, role: "editor" }));
    const edited = ok(await call(guestCookie, `${S}/quotes/modele`, "PUT", { value: { ...sharedQuote.value, margin: 0.35 }, revision: 1 })).json;
    assert.equal(edited.revision, 2, "the editor writes shared records");
    assert.equal(ok(await call(ownerCookie, `${S}/quotes/modele`)).json.value.margin, 0.35);
    await strangerSeesNothing(strangerCookie, token, botId, "5", firstVersion);

    // 6. Révocation : l'invité reçoit 404 partout.
    ok(await call(ownerCookie, `/pages/${token}/collaboration`, "POST", { userId: prev.guestId, role: null }));
    await strangerSeesNothing(guestCookie, token, botId, "6-guest", firstVersion);
    await strangerSeesNothing(strangerCookie, token, botId, "6", firstVersion);
    assert.deepEqual(ok(await call(guestCookie, "/artifact-invitations")).json.artifacts, []);

    // 7. Restauration de la première version : le code revient, les données restent.
    ok(await call(ownerCookie, `/pages/${token}/versions/${firstVersion}/restore`, "POST", { expectedVersionId: secondVersion }));
    const restored = ok(await call(ownerCookie, `/pages/${token}/export`)).text;
    assert.ok(restored.includes(MARK_V1) && !restored.includes(MARK_V2), "the first version's code is back");
    assert.deepEqual(await snapshot(), afterRestart, "restoring the code keeps the personal records");
    assert.equal(ok(await call(ownerCookie, `${S}/quotes/modele`)).json.value.margin, 0.35, "and the shared ones");
    assert.equal(await versionsCount(), 3, "the restore is itself a new version, nothing is lost");
    await strangerSeesNothing(strangerCookie, token, botId, "7", firstVersion);

    // 8. Export : le code, sans aucune valeur enregistrée.
    const exported = ok(await call(ownerCookie, `/pages/${token}/export`));
    assert.ok(exported.text.includes(MARK_V1) && exported.text.includes("window.sklubot.records('quotes'"), "the export carries the code");
    const leaks = ["Client Alpha", "Client Bêta", "Client Gamma", "Nantes", "Lille", String(QUOTES[1].value.price), String(QUOTES[2].value.price), "modele"].filter((s) => exported.text.includes(s));
    assert.deepEqual(leaks, [], "the export carries none of the saved values");
    await strangerSeesNothing(strangerCookie, token, botId, "8", firstVersion);
    // ART-14 (#292): a downloaded creation carries the offline runtime as one leading <script data-sklubot-standalone>.
    // Apart from that tag, the export is exactly the code the model first wrote.
    const standalone = /<script data-sklubot-standalone>[\s\S]*?<\/script>/;
    out({ afterRestart, versions: await versionsCount(), exportedIsFirstVersion: exported.text.replace(standalone, "") === APP_HTML, exportCarriesRuntime: standalone.test(exported.text), sawName: update!.sawName });
  }
  process.exit(0);
}

if (phase) await runPhase();
else test("ART-15: the owner's quote-app scenario, end to end, through the chat, a restart, sharing, revocation, restore and export", () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "sklubot-art15-"));
  const self = fileURLToPath(import.meta.url);
  const run = (p: string, extra: Record<string, string> = {}) => {
    const stdout = execFileSync(process.execPath, ["--import", "tsx", self], {
      cwd: path.dirname(path.dirname(self)), env: { ...process.env, ART15_DATA_DIR: dataDir, ART15_PHASE: p, ...extra }, encoding: "utf8", timeout: 150_000,
    });
    const line = stdout.split("\n").reverse().find((l) => l.startsWith("RESULT "));
    assert.ok(line, `no result from phase ${p}: ${stdout.slice(-500)}`);
    return JSON.parse(line!.slice(7));
  };
  const created = run("create");
  assert.match(created.name, /^artifact-[A-Za-z0-9_-]{8,60}$/);
  const after = run("after", { ART15_PREV: JSON.stringify(created) });
  assert.deepEqual(after.afterRestart, { clients: CLIENTS, quotes: QUOTES }, "records reloaded from SQLite in a new process");
  assert.equal(after.sawName, created.name);
  assert.equal(after.versions, 3);
  assert.equal(after.exportedIsFirstVersion, true, "after the restore, the export is exactly the code the model first wrote");
  assert.equal(after.exportCarriesRuntime, true, "the export carries the offline runtime (ART-14)");
});
