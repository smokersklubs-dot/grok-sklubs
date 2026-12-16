// Real end-to-end: the Design Studio against a REAL server (two accounts), through the real app shell.
//   1. start the server:  DATA_DIR=<tmp> SESSION_SECRET=… NO_SCHEDULER=1 COMPUTER=browser PORT=8787 PUBLIC_URL=http://127.0.0.1:5199 npx tsx server/src/index.ts
//      with two accounts alice@example.test / bob@example.test (password <name>-password-12)
//   2. node web/scripts/e2e-design-sync.mjs   (starts its own Vite dev server proxying /api to API_TARGET)
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/creative-graphics/proof"); mkdirSync(OUT, { recursive: true });
process.env.API_TARGET ??= "http://127.0.0.1:8787";
const server = await createServer({ root: ROOT, logLevel: "error", server: { host: "127.0.0.1", port: Number(process.env.E2E_PORT ?? 5199), strictPort: true } });
await server.listen();
const base = "http://127.0.0.1:" + (process.env.E2E_PORT ?? 5199); // must equal the server PUBLIC_URL (CSRF origin check)
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const results = []; const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra }); console.log(ok ? "PASS" : "FAIL", name, extra); };
const session = async (who) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", acceptDownloads: true });
  const r = await ctx.request.post(`${base}/api/auth/login`, { data: { email: `${who}@example.test`, password: `${who}-password-12` }, headers: { origin: base } });
  if (!r.ok()) throw new Error(`login ${who}: ${r.status()} ${await r.text()}`);
  return ctx;
};
const open = async (ctx) => { const p = await ctx.newPage(); await p.goto(`${base}/?studio=design`); await p.waitForSelector('[data-testid="design-studio"] canvas', { timeout: 40000 }); return p; };
const ds = (p) => p.locator('[data-testid="design-studio"]');
const status = (p) => p.locator('[role=status].ds-chip').innerText();
const waitSaved = (p) => p.waitForFunction(() => /Enregistré sur votre compte/.test(document.querySelector("[role=status].ds-chip")?.textContent ?? ""), null, { timeout: 15000 });
const api = async (ctx, method, path, data) => { const r = await ctx.request.fetch(`${base}/api${path}`, { method, data, headers: { origin: base } }); let j = null; try { j = await r.json(); } catch {} return { status: r.status(), json: j }; };
try {
  const A = await session("alice"), B = await session("bob");
  for (const c of [A, B]) for (const d of (await api(c, "GET", "/designs")).json.designs) await api(c, "DELETE", `/designs/${d.id}`); // replayable: start from empty accounts
  // 1. create from the real UI, saved on the server
  const a1 = await open(A);
  check("Alice starts with no stored design", (await api(A, "GET", "/designs")).json.designs.length === 0);
  await ds(a1).getByLabel("Titre du visuel").fill("Affiche Alice");
  await ds(a1).getByRole("button", { name: "Formes" }).click(); await ds(a1).getByRole("button", { name: "Rectangle" }).first().click(); await ds(a1).getByRole("button", { name: "Texte", exact: true }).click(); await ds(a1).getByRole("button", { name: "Titre", exact: true }).click();
  await waitSaved(a1);
  const list = (await api(A, "GET", "/designs")).json.designs;
  check("design stored on the server with its title and 2 layers", list.length === 1 && list[0].title === "Affiche Alice" && list[0].layers === 2, JSON.stringify(list[0]));
  const id = list[0].id;
  // 2. reopen fidelity (fresh page, local draft cleared: the server is the source)
  await a1.evaluate(() => localStorage.clear()); await a1.goto(`${base}/?studio=design`); await a1.waitForSelector('[data-testid="design-studio"] canvas');
  await waitSaved(a1);
  check("reopening restores title", (await ds(a1).getByLabel("Titre du visuel").inputValue()) === "Affiche Alice");
  check("reopening restores both layers", (await a1.locator(".ds-layers li").count()) === 2);
  // 3. isolation: Bob sees nothing and cannot touch it
  const b1 = await open(B);
  check("Bob's picker shows no design", /Aucun visuel/.test(await ds(b1).getByLabel("Mes visuels").innerText()));
  check("Bob cannot read Alice's design (404)", (await api(B, "GET", `/designs/${id}`)).status === 404);
  check("Bob cannot overwrite it (404)", (await api(B, "PUT", `/designs/${id}`, { doc: (await api(A, "GET", `/designs/${id}`)).json.design.doc, baseVersion: 1 })).status === 404);
  check("Bob cannot delete it (404)", (await api(B, "DELETE", `/designs/${id}`)).status === 404);
  check("Bob's list is empty", (await api(B, "GET", "/designs")).json.designs.length === 0);
  const unauth = await (await browser.newContext()).request.get(`${base}/api/designs`);
  check("no session: 401", unauth.status() === 401, String(unauth.status()));
  await b1.screenshot({ path: join(OUT, "design-sync-bob-empty.png") });
  // 4. conflict between two tabs of Alice: nothing is overwritten
  const tabA = a1, tabB = await open(A); await waitSaved(tabB);
  await ds(tabA).getByRole("button", { name: "Formes" }).click(); await ds(tabA).getByRole("button", { name: "Ellipse" }).first().click(); await waitSaved(tabA);
  await ds(tabB).getByRole("button", { name: "Image" }).first().waitFor();
  await ds(tabB).getByRole("button", { name: "Formes" }).click(); await ds(tabB).getByRole("button", { name: "Rectangle" }).first().click();
  await tabB.waitForFunction(() => /Conflit de version/.test(document.querySelector("[role=status].ds-chip")?.textContent ?? ""), null, { timeout: 15000 });
  check("stale tab gets a conflict banner", await ds(tabB).getByText("Rien n'a été écrasé").isVisible());
  const srv = (await api(A, "GET", `/designs/${id}`)).json.design;
  check("server kept the first tab's save (3 layers: rect, text, ellipse)", srv.doc.layers.length === 3 && srv.doc.layers[2].type === "ellipse");
  await tabB.screenshot({ path: join(OUT, "design-sync-conflict.png") });
  await ds(tabB).getByRole("button", { name: "Garder le mien en copie" }).click(); await waitSaved(tabB);
  const after = (await api(A, "GET", "/designs")).json.designs;
  check("keeping a copy creates a second design, original intact", after.length === 2 && after.some((d) => /\(copie\)/.test(d.title)) && (await api(A, "GET", `/designs/${id}`)).json.design.doc.layers.length === 3);
  // 4b. companions: per-project grant from the UI, then a REAL canvix_edit tool call, then the owner's conflict
  for (const b of (await api(A, "GET", "/bots")).json.bots ?? []) if (b.name === "Boule test") await api(A, "DELETE", `/bots/${b.id}`); // replayable
  const botId = (await api(A, "POST", "/bots", { name: "Boule test" })).json.bot.id;
  const sA = await ds(tabA).getByRole("button", { name: "Compagnons" }); await sA.click();
  check("no grant yet: API shows no companion", (await api(A, "GET", `/designs/${id}`)).json.design.bots.length === 0);
  const cb = ds(tabA).locator('[data-testid="design-team"]').getByLabel("Boule test");
  await cb.waitFor(); await cb.click(); await tabA.waitForTimeout(800);
  check("ticking the companion grants it on this design only", JSON.stringify((await api(A, "GET", `/designs/${id}`)).json.design.bots) === JSON.stringify([botId]));
  const helper = join(ROOT, "../server/e2e/design-botedit.mts"), run = (bid, did, v, n) => JSON.parse(execFileSync("npx", ["tsx", "e2e/design-botedit.mts", bid, did, String(v), n], { cwd: join(ROOT, "../server"), env: process.env, encoding: "utf8" }).trim().split("\n").pop());
  const v0 = (await api(A, "GET", `/designs/${id}`)).json.design.version;
  const ok = run(botId, id, v0, "Par le compagnon");
  check("companion tool edits the shared design", !ok.isError, ok.content);
  const stale = run(botId, id, v0, "Version périmée");
  check("same version again is refused (conflict)", stale.isError && /conflict/i.test(stale.content), stale.content);
  const mine = (await api(A, "GET", `/designs/${id}`)).json.design;
  check("design now has the companion's layer, marked as companion-made, updatedBy bot", mine.doc.layers.length === 4 && mine.doc.layers[3].provenance?.source === "bot" && mine.updatedBy === `bot:${botId}`);
  await tabA.screenshot({ path: join(OUT, "design-sync-companions.png") });
  // (a) idle owner: the open screen follows the companion's change by itself (poll shortened for the test)
  await tabA.evaluate(() => { window.__DS_POLL_MS = 1000; });
  await tabA.waitForFunction(() => document.querySelectorAll(".ds-layers li").length === 4, null, { timeout: 20000 }).catch(() => {});
  await ds(tabA).getByRole("button", { name: /^Calques/ }).click();
  check("idle owner sees the companion's layer without reloading", (await tabA.locator(".ds-layers li").count()) === 4);
  // (b) owner has unsaved work while a companion writes: conflict, nothing overwritten
  await tabA.evaluate(() => { window.__DS_POLL_MS = 600000; }); await tabA.waitForTimeout(1200);
  const v1 = (await api(A, "GET", `/designs/${id}`)).json.design.version;
  const ok2 = run(botId, id, v1, "Deuxième ajout");
  check("second companion edit lands (the owner's screen does not follow: polling paused)", !ok2.isError, ok2.content);
  await ds(tabA).getByRole("button", { name: "Formes" }).click(); await ds(tabA).getByRole("button", { name: "Rectangle" }).first().click();
  await tabA.waitForFunction(() => /Conflit de version/.test(document.querySelector("[role=status].ds-chip")?.textContent ?? ""), null, { timeout: 15000 });
  check("owner's save then shows the conflict, nothing overwritten", (await api(A, "GET", `/designs/${id}`)).json.design.doc.layers.length === 5);
  await ds(tabA).getByRole("button", { name: "Reprendre la version enregistrée" }).click(); await waitSaved(tabA);
  check("reloading shows the companion's layers", (await tabA.locator(".ds-layers li").count()) === 5);
  await ds(tabA).getByRole("button", { name: "Compagnons" }).click(); await cb.click(); await tabA.waitForTimeout(800);
  check("revoking removes the grant", (await api(A, "GET", `/designs/${id}`)).json.design.bots.length === 0);
  const denied = run(botId, id, (await api(A, "GET", `/designs/${id}`)).json.design.version, "Après révocation");
  check("tool refused after revocation", denied.isError, denied.content);
  check("Bob cannot grant Alice's companion on his side", (await api(B, "PUT", `/designs/${id}/bots`, { bots: [botId] })).status === 404);
  // 5. two-step delete
  await ds(tabB).getByRole("button", { name: "Supprimer", exact: true }).click();
  check("delete needs a confirmation click", (await api(A, "GET", "/designs")).json.designs.length === 2 && await ds(tabB).getByRole("button", { name: "Confirmer la suppression" }).isVisible());
  await ds(tabB).getByRole("button", { name: "Confirmer la suppression" }).click(); await tabB.waitForTimeout(800);
  check("confirmed delete removes it", (await api(A, "GET", "/designs")).json.designs.length === 1);
  check("Bob's data still untouched and empty", (await api(B, "GET", "/designs")).json.designs.length === 0);
  await tabA.screenshot({ path: join(OUT, "design-sync-alice.png") });
} finally { await browser.close(); await server.close(); }
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`);
writeFileSync(join(OUT, "design-sync-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
process.exit(failed.length ? 1 : 0);
