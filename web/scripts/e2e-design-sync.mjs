// Real end-to-end: the Design Studio against a REAL server (two accounts), through the real app shell.
//   1. start the server:  DATA_DIR=<tmp> SESSION_SECRET=… NO_SCHEDULER=1 COMPUTER=browser PORT=8787 PUBLIC_URL=http://127.0.0.1:5199 node --import tsx server/src/index.ts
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
/** Waits until the account's design has reached at least this server version (autosave is debounced, the status chip can still say "saved"). */
const reached = async (ctx, did, v) => { for (let i = 0; i < 60; i++) { if ((await api(ctx, "GET", `/designs/${did}`)).json.design.version >= v) return; await new Promise((r) => setTimeout(r, 500)); } throw new Error(`design never reached version ${v}`); };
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
  await ds(a1).getByRole("button", { name: "Rectangle" }).first().click(); await ds(a1).getByRole("button", { name: "Texte" }).first().click();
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
  await ds(tabA).getByRole("button", { name: "Ellipse" }).first().click(); await waitSaved(tabA);
  await ds(tabB).getByRole("button", { name: "Image" }).first().waitFor();
  await ds(tabB).getByRole("button", { name: "Rectangle" }).first().click();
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
  const helper = join(ROOT, "../server/e2e/design-botedit.mts"), run = (bid, did, v, n, c) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", helper, bid, did, String(v), n, ...(c ? [c] : [])], { cwd: join(ROOT, "../server"), env: process.env, encoding: "utf8" }).trim().split("\n").pop());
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
  await ds(tabA).getByRole("button", { name: "Rectangle" }).first().click();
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
  await ds(tabB).getByRole("button", { name: "Supprimer" }).click();
  check("delete needs a confirmation click", (await api(A, "GET", "/designs")).json.designs.length === 2 && await ds(tabB).getByRole("button", { name: "Confirmer la suppression" }).isVisible());
  await ds(tabB).getByRole("button", { name: "Confirmer la suppression" }).click(); await tabB.waitForTimeout(800);
  check("confirmed delete removes it", (await api(A, "GET", "/designs")).json.designs.length === 1);
  check("Bob's data still untouched and empty", (await api(B, "GET", "/designs")).json.designs.length === 0);
  // ---- second tranche: library with thumbnails, templates, brand kit, history, companions on pages
  const nav = (pg, label) => ds(pg).locator(".ds-nav").getByRole("button", { name: label }).click();
  await nav(tabA, "Bibliothèque");
  const card = tabA.locator('[data-testid="design-library"] .ds-card').first();
  await card.waitFor();
  const imgOk = await tabA.waitForFunction(() => { const i = document.querySelector('[data-testid="design-library"] .ds-card-pic img'); return !!i && i.complete && i.naturalWidth > 100; }, null, { timeout: 15000 }).then(() => true, () => false);
  check("the library card shows a real thumbnail served by the account's own route", imgOk);
  const t1 = await A.request.get(`${base}/api/designs/${id}/thumb`);
  check("thumbnail: image/jpeg for the owner", t1.status() === 200 && /image\/jpeg/.test(t1.headers()["content-type"] ?? ""));
  check("thumbnail: 404 for another account", (await B.request.get(`${base}/api/designs/${id}/thumb`)).status() === 404);
  await card.getByRole("button", { name: "Dupliquer" }).click(); await tabA.waitForTimeout(900);
  check("duplicating from the library makes a second design", (await api(A, "GET", "/designs")).json.designs.length === 2);
  await tabA.locator('[data-testid="design-library"] .ds-card').first().getByRole("button", { name: "Garder comme modèle" }).click(); await tabA.waitForTimeout(900);
  const tpls = (await api(A, "GET", "/designs?kind=template")).json.designs;
  check("keep as template: a template of the account, not in the designs list", tpls.length === 1 && (await api(A, "GET", "/designs")).json.designs.length === 2, `${tpls.length} templates`);
  check("Bob has no template", (await api(B, "GET", "/designs?kind=template")).json.designs.length === 0);
  check("Bob cannot copy Alice's design or template (404)", (await api(B, "POST", `/designs/${id}/copy`, {})).status === 404 && (await api(B, "POST", `/designs/${tpls[0].id}/copy`, {})).status === 404);
  await nav(tabA, "Formats et modèles");
  check("the new-design screen offers 8 built-in templates", (await tabA.locator('[data-testid="design-templates"] .ds-card').count()) === 8);
  check("and my own template", (await tabA.locator('[data-testid="design-my-templates"] .ds-card').count()) === 1);
  const before = (await api(A, "GET", "/designs")).json.designs.length;
  await tabA.getByRole("button", { name: /Utiliser le modèle · Promotion/ }).click(); await waitSaved(tabA);
  const promo = (await api(A, "GET", "/designs")).json.designs.find((d) => d.title === "Promotion");
  check("a built-in template creates a stored design in the user's language", !!promo && promo.layers === 5 && (await api(A, "GET", `/designs/${promo.id}`)).json.design.doc.layers.some((l) => l.text === "GRANDE PROMO"), JSON.stringify(promo));
  check("it is a new design, the others untouched", (await api(A, "GET", "/designs")).json.designs.length === before + 1);
  await nav(tabA, "Formats et modèles");
  await tabA.locator(".ds-format-card").nth(1).click(); await tabA.waitForTimeout(500);
  check("choosing a blank format opens an empty page of that size", (await tabA.locator(".ds-foot").innerText()).includes("1080×1920") && (await tabA.locator(".ds-layers li:not(.ds-empty)").count()) === 0);
  // open the Promotion design again (library) for the brand and history steps
  await nav(tabA, "Bibliothèque");
  await tabA.locator('[data-testid="design-library"] .ds-card', { hasText: "Promotion" }).locator(".ds-card-pic").click(); await waitSaved(tabA);
  // brand kit
  await nav(tabA, "Charte de marque");
  const brand = tabA.locator('[data-testid="design-brand"]');
  await brand.getByLabel("Nom de la marque").fill("Maison Fictive");
  await brand.getByLabel("Couleur", { exact: true }).fill("#ff8800"); await brand.getByLabel("Nom de la couleur").fill("Orange maison"); await brand.getByRole("button", { name: "Ajouter la couleur" }).click();
  await brand.getByLabel(/Georgia/).check();
  const PNG1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await brand.locator("input[type=file]").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG1 });
  await brand.getByRole("button", { name: "Enregistrer la charte" }).click(); await brand.getByRole("button", { name: "Charte enregistrée" }).waitFor();
  const kit = (await api(A, "GET", "/designs/brand")).json.brand;
  check("brand kit stored on the account (name, colour, font, logo)", kit.name === "Maison Fictive" && kit.colors[0]?.value === "#ff8800" && kit.fonts[0] === "Georgia" && kit.logo?.startsWith("data:image/png"), JSON.stringify({ ...kit, logo: kit.logo?.slice(0, 20) }));
  check("Bob's brand kit is empty", (await api(B, "GET", "/designs/brand")).json.brand.colors.length === 0 && (await api(B, "GET", "/designs/brand")).json.brand.name === "");
  check("a hostile brand kit is refused", (await api(A, "PUT", "/designs/brand", { colors: [{ name: "x", value: "url(x)" }] })).status === 400 && (await api(A, "PUT", "/designs/brand", { logo: "https://evil.example/x.png" })).status === 400);
  await nav(tabA, "Éditeur"); await ds(tabA).getByRole("button", { name: /^Calques/ }).click(); // (the side panel still showed the Companions tab from the earlier step)
  const pd = (await api(A, "GET", "/designs")).json.designs.find((d) => d.title === "Promotion");
  const pv0 = (await api(A, "GET", `/designs/${pd.id}`)).json.design.version;
  await ds(tabA).getByRole("button", { name: "Logo" }).first().click(); await tabA.waitForTimeout(700);
  { const n = await tabA.locator(".ds-layers li:not(.ds-empty)").count(); check("the logo tool adds the brand logo as an image layer", n === 6, `${n} layers; ${await tabA.locator(".ds-err").allInnerTexts()}`); }
  await tabA.locator(".ds-layers li").nth(5).locator(".ds-name").click(); // an original layer (the list is top-first)
  await ds(tabA).getByRole("button", { name: "Style" }).click();
  await tabA.locator('[data-testid="brand-swatches"] button').first().click(); await reached(A, pd.id, pv0 + 1); // the logo and the colour land in the same debounced save
  check("a brand colour can be applied to a layer", (await api(A, "GET", `/designs/${pd.id}`)).json.design.doc.layers.some((l) => l.fill === "#ff8800"));
  // history
  await ds(tabA).getByRole("button", { name: "Rectangle" }).first().click(); await reached(A, pd.id, pv0 + 2);
  await ds(tabA).getByRole("button", { name: "Ellipse" }).first().click(); await reached(A, pd.id, pv0 + 3);
  await ds(tabA).getByRole("button", { name: "Historique" }).click();
  const hv = tabA.locator('[data-testid="design-history"] li');
  await hv.first().waitFor(); const nVer = await hv.count();
  const verList = (await api(A, "GET", `/designs/${pd.id}/versions`)).json.versions;
  check("history lists every saved version (newest first)", nVer === verList.length && nVer >= 4 && verList[0].version > verList[nVer - 1].version, `${nVer} versions`);
  await hv.last().locator(".ds-name").click(); await tabA.locator('[data-testid="design-history"] .ds-mini').waitFor();
  check("clicking a version previews it", await tabA.locator('[data-testid="design-history"] .ds-mini').isVisible());
  const curV = (await api(A, "GET", `/designs/${pd.id}`)).json.design.version;
  await hv.last().getByRole("button", { name: "Restaurer" }).click(); await tabA.waitForFunction(() => /restaurée/.test(document.querySelector(".ds-note")?.textContent ?? ""), null, { timeout: 15000 });
  const rest = (await api(A, "GET", `/designs/${pd.id}`)).json.design;
  check("restoring makes a NEW version with the old content (5 layers)", rest.version > curV && rest.doc.layers.length === 5 && rest.doc.layers.every((l) => l.fill !== "#ff8800"));
  check("the history kept everything (restore is itself a version)", (await api(A, "GET", `/designs/${pd.id}/versions`)).json.versions.length === nVer + 1);
  check("Bob cannot read or restore Alice's history (404)", (await api(B, "GET", `/designs/${pd.id}/versions`)).status === 404 && (await api(B, "POST", `/designs/${pd.id}/restore`, { version: 1, baseVersion: rest.version })).status === 404);
  // companion on pages: grant, then a REAL tool call adding a page with an animated, shadowed layer
  await api(A, "PUT", `/designs/${pd.id}/bots`, { bots: [botId] });
  const cmds = JSON.stringify([{ op: "addPage", name: "Page du compagnon", width: 1080, height: 1920 }, { op: "add", page: 1, layer: { type: "text", name: "Titre", x: 60, y: 200, width: 900, height: 200, fill: "#ff8800", text: "Fait par le compagnon", fontSize: 80, fontFamily: "Georgia", shadow: { x: 4, y: 4, blur: 8, color: "#00000066" }, anim: { kind: "pop", ms: 700, delay: 100 } } }]);
  await tabA.addInitScript(() => { window.__DS_POLL_MS = 1000; }); await tabA.goto(`${base}/?studio=design`); await tabA.waitForSelector('[data-testid="design-studio"] canvas'); await waitSaved(tabA); // idle owner, quick poll
  const vv = (await api(A, "GET", `/designs/${pd.id}`)).json.design.version;
  const pr = run(botId, pd.id, vv, "pages", cmds);
  check("the companion adds a page with an animated, shadowed brand-coloured text in one atomic batch", !pr.isError, pr.content);
  await tabA.waitForFunction(() => document.querySelectorAll('[data-testid="design-pages"] ul button:not(.ds-addpage)').length === 2, null, { timeout: 25000 });
  check("the open editor follows: a second page appears with the companion's name", (await tabA.locator('[data-testid="design-pages"] ul button').nth(1).innerText()) === "Page du compagnon");
  await tabA.locator('[data-testid="design-pages"] ul button').nth(1).click();
  check("the companion's layer is on its own page", (await tabA.locator(".ds-layers li:not(.ds-empty)").count()) === 1);
  const bd = (await api(A, "GET", `/designs/${pd.id}`)).json.design;
  check("server: 2 pages, the companion's layer has effects and animation, marked as companion-made", bd.doc.pages?.length === 1 && bd.doc.pages[0].layers[0].anim?.kind === "pop" && bd.doc.pages[0].layers[0].shadow.blur === 8 && bd.doc.pages[0].layers[0].provenance?.source === "bot");
  await tabA.screenshot({ path: join(OUT, "design-sync-pages-companion.png") });
  await tabA.screenshot({ path: join(OUT, "design-sync-alice.png") });
  // Switch sessions on one device without clearing its browser drafts. Keep Alice's original tab open too.
  await tabA.waitForFunction(() => Object.keys(localStorage).some((key) =>
    key.startsWith("sklubot.offline.v1.canvix.user.") && JSON.parse(localStorage.getItem(key) || "null")?.layers?.length > 0
  ));
  await A.clearCookies();
  await A.addCookies(await B.cookies());
  const bob = await open(A);
  await bob.waitForFunction(() => /Brouillon local|Enregistré sur votre compte/.test(document.querySelector("[role=status].ds-chip")?.textContent ?? ""));
  check("switching accounts in the same browser never opens Alice's local draft for Bob", await bob.locator(".ds-layers li:not(.ds-empty)").count() === 0);
  await bob.waitForTimeout(2000); // longer than the autosave delay
  check("Alice's local draft was not uploaded to Bob", (await api(B, "GET", "/designs")).json.designs.length === 0);
  await ds(bob).getByRole("button", { name: "Rectangle" }).first().click();
  await waitSaved(bob);
  const bobDesign = (await api(B, "GET", "/designs")).json.designs[0];
  await bob.waitForTimeout(2800); // allow two autosave cycles without input
  const bobStored = (await api(B, "GET", `/designs/${bobDesign.id}`)).json.design;
  check("an untitled design is saved once while idle", bobStored.doc.layers.length === 1 && bobStored.version === 1 && bobStored.title === "Sans titre", `version ${bobStored.version}, ${bobStored.doc.layers.length} layers`);
  const staleSave = tabA.waitForResponse((response) =>
    response.request().method() === "PUT" && response.url() === `${base}/api/designs/${pd.id}`
  );
  await ds(tabA).getByRole("button", { name: "Rectangle" }).first().click();
  const refused = await staleSave;
  check("an old tab cannot save after the browser account changes", refused.status() === 409 && (await refused.json()).code === "account_changed");
} finally { await browser.close(); await server.close(); }
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`);
writeFileSync(join(OUT, "design-sync-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
process.exit(failed.length ? 1 : 0);
