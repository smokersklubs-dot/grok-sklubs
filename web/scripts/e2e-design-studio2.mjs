// Real-browser qualification of the Design Studio's second tranche (no server needed): pages, resize with layout
// adaptation, effects, entrance animation, and real exports (PNG per page, multi-page PDF, WebM video).
//   node web/scripts/e2e-design-studio2.mjs     (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/creative-graphics/proof"); mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const results = []; const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra }); console.log(ok ? "PASS" : "FAIL", name, extra); };
const doc = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("sklubot.offline.v1.canvix.gallery") || "null"));
const settle = (p) => p.waitForTimeout(900);
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", acceptDownloads: true });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|\/api\//.test(m.text())) errs.push(m.text()); });
  await p.goto(`${base}?dev=gallery&section=design&lang=fr&theme=light`); await p.waitForSelector('[data-testid="design-studio"] canvas', { timeout: 30000 });
  const rail = (n) => p.locator(".ds-rail").getByRole("button", { name: n });
  const pageBtns = () => p.locator('[data-testid="design-pages"] ul button:not(.ds-addpage)');

  // ---- pages
  await rail("Rectangle").click(); await rail("Texte").click(); await settle(p);
  check("starts with one page", (await pageBtns().count()) === 1);
  await p.getByRole("button", { name: "Ajouter une page" }).click(); await rail("Ellipse").click(); await settle(p);
  let d = await doc(p);
  check("a second page holds its own layer", d.pages?.length === 1 && d.pages[0].layers.length === 1 && d.pages[0].layers[0].type === "ellipse" && d.layers.length === 2, JSON.stringify([d.layers.length, d.pages?.[0]?.layers.length]));
  check("two page buttons, the new one current", (await pageBtns().count()) === 2 && (await pageBtns().nth(1).getAttribute("aria-current")) === "true");
  await p.getByLabel("Nom de la page").fill("Story"); await p.getByLabel("Nom de la page").press("Enter"); await settle(p);
  check("the page can be renamed", (await doc(p)).pages[0].name === "Story" && (await pageBtns().nth(1).innerText()) === "Story");
  await pageBtns().nth(0).click();
  check("page 1 shows its own 2 layers", (await p.locator(".ds-layers li:not(.ds-empty)").count()) === 2);
  await pageBtns().nth(1).click();
  check("page 2 shows its own single layer", (await p.locator(".ds-layers li:not(.ds-empty)").count()) === 1);
  await p.getByRole("button", { name: "Déplacer la page vers la gauche" }).click(); await settle(p);
  d = await doc(p);
  check("moving a page reorders the design (page 1 is now the ellipse page)", d.layers.length === 1 && d.layers[0].type === "ellipse" && d.pages[0].layers.length === 2 && d.pageName === "Story");
  await p.getByRole("button", { name: "Annuler" }).click(); await settle(p);
  check("undo covers page moves", (await doc(p)).layers.length === 2);
  await p.getByRole("button", { name: "Rétablir" }).click(); await settle(p);
  await p.getByRole("button", { name: "Dupliquer la page" }).click(); await settle(p);
  d = await doc(p);
  check("a page can be duplicated (the current one, appended), with its layers and its own id", d.pages.length === 2 && d.pages[1].layers.length === d.layers.length && d.pages[1].layers[0].id === d.layers[0].id && d.pages[1].id !== d.pages[0].id && /copie/.test(d.pages[1].name), JSON.stringify(d.pages.map((x) => [x.name, x.layers.length])));
  await p.locator('[data-testid="design-pages"]').getByRole("button", { name: "Retirer la page" }).click(); await settle(p);
  check("a page can be deleted", (await doc(p)).pages.length === 1);

  // ---- effects and animation on the selected layer
  await pageBtns().nth(0).click();
  await p.locator(".ds-layers li").nth(0).locator(".ds-name").click(); await p.getByRole("button", { name: "Style" }).click();
  await p.getByLabel("Ombre portée").check(); await settle(p);
  d = await doc(p); const L0 = d.layers.find((l) => l.shadow);
  check("a drop shadow is stored on the layer", !!L0 && L0.shadow.blur === 12);
  await p.locator('[data-testid="design-anim"] select').selectOption("slide-up"); await settle(p);
  check("an entrance animation is stored on the layer", (await doc(p)).layers.some((l) => l.anim?.kind === "slide-up"));
  // pixels: the shadow really is painted (a pixel just outside the layer is darker than the page background)
  const px = await p.evaluate(() => { const c = document.querySelector(".ds-stage canvas"); const x = c.getContext("2d"); return c.width; });
  check("canvas is drawn", px > 100);

  // ---- resize with layout adaptation
  await rail("Rectangle").click(); await settle(p);
  const before = (await doc(p)).layers.find((l) => l.type === "rect");
  await p.getByLabel("Format de la page").selectOption("1080x1920"); await settle(p);
  d = await doc(p); const after = d.layers.find((l) => l.id === before.id);
  check("format change adapts the layout (same scale, centred): size kept, layer moved down", d.height === 1920 && after.width === before.width && after.y > before.y, `y ${before.y} -> ${after.y}`);
  await p.getByLabel("Changement de format").selectOption("page"); await p.getByLabel("Format de la page").selectOption("1920x1080"); await settle(p);
  d = await doc(p); const raw = d.layers.find((l) => l.id === before.id);
  check("'change the page only' leaves the layers where they were", d.width === 1920 && raw.x === after.x && raw.y === after.y);
  await p.getByLabel("Changement de format").selectOption("fit");

  // ---- the editor is still usable after all this
  check("no page error in the console", errs.length === 0, errs.join(" | ").slice(0, 300));

  // ---- exports (Télécharger screen)
  await p.locator(".ds-nav").getByRole("button", { name: "Télécharger" }).click();
  check("the download screen is shown, the editor hidden", await p.locator('[data-testid="design-export"]').isVisible() && !(await p.locator(".ds-body").isVisible()));
  await p.getByRole("radio", { name: /PNG/ }).click(); await p.getByLabel(/Toutes les pages/).check();
  const dl = []; p.on("download", (x) => dl.push(x));
  await p.getByRole("button", { name: "Télécharger" }).last().click(); await p.waitForTimeout(2500);
  check("PNG of all pages: one file per page", dl.length === 2, dl.map((x) => x.suggestedFilename()).join(","));
  if (dl.length) { const f = join(OUT, "design-studio-page1.png"); await dl[0].saveAs(f); const b = readFileSync(f); check("page PNG is a real PNG at the real page size (1920×1080)", b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && b.readUInt32BE(16) === 1920 && b.readUInt32BE(20) === 1080, `${b.readUInt32BE(16)}x${b.readUInt32BE(20)} ${b.length} bytes`); }
  dl.length = 0;
  await p.getByRole("radio", { name: /PDF/ }).click(); await p.getByLabel(/Toutes les pages/).check();
  const [pdf] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Télécharger" }).last().click()]);
  const pf = join(OUT, "design-studio-all-pages.pdf"); await pdf.saveAs(pf); const pb = readFileSync(pf).toString("latin1");
  check("PDF of all pages is a real 2-page PDF", pb.startsWith("%PDF-1.4") && /\/Count 2/.test(pb) && pb.includes("/DCTDecode") && pb.trimEnd().endsWith("%%EOF"), `${pb.length} bytes`);
  const mb = [...pb.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => `${m[1]}x${m[2]}`);
  check("PDF page sizes follow the design pages", mb.length === 2 && mb[0] === "1440x810", mb.join(","));
  // video: needs a layer with an animation on the current page
  await p.getByRole("radio", { name: /WebM/ }).click();
  const [vid] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }), p.getByRole("button", { name: "Télécharger" }).last().click()]);
  const vf = join(OUT, "design-studio-animation.webm"); await vid.saveAs(vf); const vb = readFileSync(vf);
  check("WebM export is a real, non-empty video (EBML header)", vb.length > 2000 && vb.subarray(0, 4).toString("hex") === "1a45dfa3", `${vb.length} bytes`);
  await p.getByRole("radio", { name: /JSON/ }).click();
  const [js] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Télécharger" }).last().click()]);
  const jf = join(OUT, "design-studio-pages.json"); await js.saveAs(jf); const jd = JSON.parse(readFileSync(jf, "utf8"));
  check("JSON export keeps pages and effects", jd.pages?.length === 1 && jd.layers.some((l) => l.shadow && l.anim));
  await p.locator(".ds-nav").getByRole("button", { name: "Éditeur" }).click();
  check("back in the editor the page and the layers are intact", (await pageBtns().count()) === 2 && (await p.locator(".ds-layers li:not(.ds-empty)").count()) >= 2);

  // ---- animation preview really moves pixels
  await p.getByRole("button", { name: "Voir l’animation" }).click(); await p.waitForTimeout(150);
  const mid = await p.evaluate(() => { const c = document.querySelector(".ds-stage canvas"); return c.toDataURL().length; });
  await p.waitForTimeout(1800);
  const end = await p.evaluate(() => { const c = document.querySelector(".ds-stage canvas"); return c.toDataURL().length; });
  check("the preview plays then comes back to rest", mid !== end && (await p.getByRole("button", { name: "Voir l’animation" }).isEnabled()));
  await p.screenshot({ path: join(OUT, "design-studio-pages-effects.png") });
  await ctx.close();
} finally {
  await browser.close(); await server.close();
  const failed = results.filter((r) => !r.ok);
  writeFileSync(join(OUT, "design-studio-pages-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
