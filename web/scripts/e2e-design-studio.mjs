// Real-browser qualification of the SKLUBS Design Studio (Konva): create, edit, undo/redo, save, reload, export, limits.
//   node web/scripts/e2e-design-studio.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
let THEME = "light";
const url = (lang = "fr") => `${base}?dev=gallery&section=design&lang=${lang}&theme=${THEME}`;
const doc = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("sklubs.design.draft.v1") || "null"));
try {
  for (const [name, w, h, mobile] of [["desktop", 1440, 900, false], ["mobile", 390, 844, true], ["tablet", 820, 1180, true]]) {
    for (const theme of ["light", "dark"]) {
      THEME = theme;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, acceptDownloads: true });
      const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
      await p.goto(url()); await p.waitForSelector('[data-testid="design-studio"] canvas', { timeout: 30000 });
      const tag = `${name}/${theme}`;
      check(`${tag} theme really applied`, (await p.evaluate(() => document.documentElement.dataset.theme)) === theme, await p.evaluate(() => document.documentElement.dataset.theme));
      check(`${tag} title is SKLUBS`, (await p.locator(".ds-modal, [role=dialog]").first().innerText()).includes("Design Studio SKLUBS"));
      check(`${tag} no 'canvix' visible`, !/canvix/i.test(await p.locator("body").innerText()));
      // Maquette : le rail ouvre un panneau (Formes, Texte) ; on y choisit l'élément.
      await p.getByRole("button", { name: "Formes" }).click(); await p.getByRole("button", { name: "Rectangle" }).first().click();
      await p.getByRole("button", { name: "Texte", exact: true }).click(); await p.getByRole("button", { name: "Titre", exact: true }).click();
      await p.getByRole("button", { name: "Formes" }).click(); await p.getByRole("button", { name: "Ellipse" }).first().click();
      await p.waitForTimeout(900);
      let d = await doc(p);
      check(`${tag} 3 layers saved`, d?.layers?.length === 3, JSON.stringify(d?.layers?.map((l) => l.type)));
      const noOverflow = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      check(`${tag} no horizontal overflow`, noOverflow);
      if (!mobile && theme === "light") {
        await p.getByRole("button", { name: "Annuler" }).click(); await p.waitForTimeout(900);
        check("undo removes last layer", (await doc(p)).layers.length === 2);
        await p.getByRole("button", { name: "Rétablir" }).click(); await p.waitForTimeout(900);
        check("redo restores it", (await doc(p)).layers.length === 3);
        // independent layer: hide the rectangle, others unchanged
        await p.getByRole("button", { name: /^Calques/ }).click();
        const before = (await doc(p)).layers; await p.locator(".ds-layers li").nth(2).getByRole("button", { name: /Afficher/ }).click(); await p.waitForTimeout(900);
        const after = (await doc(p)).layers;
        check("layer visibility is independent", after[0].visible === false && after[1].visible === true && after[2].visible === true && before[1].x === after[1].x);
        // real mouse drag on canvas moves selected layer
        const first = (await doc(p)).layers[2]; await p.locator(".ds-layers li").nth(0).locator(".ds-name").click();
        const cv = await p.locator(".ds-stage canvas").first().boundingBox();
        const sc = cv.width / 1080; const cx = cv.x + (first.x + first.width / 2) * sc, cy = cv.y + (first.y + first.height / 2) * sc;
        await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + 60, cy + 40, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(900);
        const moved = (await doc(p)).layers[2]; const ex = 60 / sc, ey = 40 / sc; // the mouse moved 60x40 screen px: the layer's top-left must follow (snap tolerance 30 page units)
        check("mouse drag moves the layer by the dragged distance", Math.abs(moved.x - first.x - ex) < 30 && Math.abs(moved.y - first.y - ey) < 30, `${first.type}: ${first.x},${first.y} -> ${moved.x},${moved.y} (expected ~+${Math.round(ex)},+${Math.round(ey)})`);
        // reload fidelity
        const saved = await doc(p); await p.reload(); await p.waitForSelector('[data-testid="design-studio"] canvas');
        await p.waitForTimeout(900); check("reload restores identical document", JSON.stringify(await doc(p)) === JSON.stringify(saved));
        // exports
        await p.getByRole("button", { name: "Télécharger" }).click();
        const [png] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Exporter PNG" }).click()]);
        const pf = join(OUT, "design-studio-export.png"); await png.saveAs(pf); const head = readFileSync(pf).subarray(0, 8).toString("hex");
        check("PNG export is a real PNG", head === "89504e470d0a1a0a", `${readFileSync(pf).length} bytes`);
        const [js] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "JSON" }).click()]);
        const jf = join(OUT, "design-studio-export.json"); await js.saveAs(jf);
        check("JSON export is valid versioned document", JSON.parse(readFileSync(jf, "utf8")).schema === "sklubs.graphic.v1");
        // hostile import refused
        const bad = join(tmpdir(), "sklubs-hostile.json"); writeFileSync(bad, JSON.stringify({ ...JSON.parse(readFileSync(jf, "utf8")), layers: [{ id: "x", type: "image", name: "x", x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1, visible: true, locked: false, src: "https://evil.test/a.png" }] }));
        await p.locator('input[type=file][accept="application/json"]').setInputFiles(bad);
        const refusal = await p.locator(".ds-err").waitFor({ timeout: 5000 }).then(() => p.locator(".ds-err").innerText(), () => "");
        check("hostile JSON import refused with a readable message", /Image refusée/.test(refusal), refusal);
        // reopen exported JSON on a fresh device
        const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" }); const p2 = await ctx2.newPage();
        await p2.goto(url()); await p2.waitForSelector('[data-testid="design-studio"] canvas');
        await p2.locator('input[type=file][accept="application/json"]').setInputFiles(jf); await p2.waitForTimeout(900);
        const re = await doc(p2); check("exported JSON reopens faithfully", re.layers.length === saved.layers.length && re.layers[2].x === saved.layers[2].x);
        await ctx2.close();
      }
      await p.screenshot({ path: join(OUT, `design-studio-${name}-${theme}.png`) });
      check(`${tag} no page errors`, errs.length === 0, errs.slice(0, 2).join("|"));
      await ctx.close();
    }
  }
  // Empty state, precision fields and invalid values (fresh private context = empty draft).
  THEME = "light";
  const c3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" }); const q = await c3.newPage();
  await q.goto(url()); await q.waitForSelector('[data-testid="design-studio"] canvas');
  check("empty state shows one clear action", await q.getByRole("button", { name: "Ajouter un titre" }).isVisible());
  await q.getByRole("button", { name: "Ajouter un titre" }).click(); await q.waitForTimeout(900);
  let dd = await doc(q); check("empty-state action adds a text layer", dd.layers.length === 1 && dd.layers[0].type === "text");
  check("empty state disappears once a layer exists", !(await q.getByRole("button", { name: "Ajouter un titre" }).isVisible()));
  await q.getByRole("button", { name: "Position", exact: true }).click();
  await q.locator(".ds-num label").nth(0).locator("input").fill("123"); await q.waitForTimeout(900);
  check("numeric X field moves the layer exactly", (await doc(q)).layers[0].x === 123);
  const w0 = (await doc(q)).layers[0].width; await q.locator(".ds-num label").nth(2).locator("input").fill("0"); await q.waitForTimeout(300);
  check("invalid width refused, document unchanged, message shown", (await doc(q)).layers[0].width === w0 && await q.locator(".ds-err").isVisible());
  await q.screenshot({ path: join(OUT, "design-studio-style-panel.png") });
  // Magic Layers: fictional picture (sky, disc, bar) -> image layer -> split into zones, one undo step
  {
    const b64 = await q.evaluate(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 150; const x = c.getContext("2d"); x.fillStyle = "#1e3cb4"; x.fillRect(0, 0, 200, 150); x.fillStyle = "#c81e28"; x.beginPath(); x.arc(100, 60, 35, 0, 7); x.fill(); x.fillStyle = "#f0d228"; x.fillRect(20, 120, 160, 20); return c.toDataURL("image/png").split(",")[1]; });
    const pf = join(tmpdir(), "sklubs-magic-source.png"); writeFileSync(pf, Buffer.from(b64, "base64"));
    await q.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(pf); await q.waitForTimeout(900);
    await q.getByRole("button", { name: "Magic Layers" }).click();
    check("image layer shows the Magic Layers panel", await q.getByTestId("design-magic").isVisible());
    const n0 = (await doc(q)).layers.length;
    await q.getByRole("button", { name: "Séparer en calques" }).click();
    await q.waitForFunction((n) => document.querySelectorAll(".ds-layers li").length > n, n0, { timeout: 15000 }).catch(() => {});
    await q.waitForTimeout(900);
    const dm = await doc(q), zs = dm.layers.filter((l) => l.provenance?.note === "magic-layers");
    check("split produced 3 zone layers replacing the image", zs.length === 3 && dm.layers.length === n0 + 2 && zs.every((l) => l.type === "image" && /^data:image\/png;base64,/.test(l.src)), String(zs.length));
    check("largest zone is at the back, same placement as the source", zs[0].width >= zs[1].width && Math.abs(zs[0].x - 40) < 2 && Math.abs(zs[0].y - 40) < 2, JSON.stringify([zs[0].x, zs[0].y, zs[0].width, zs[0].height]));
    await q.screenshot({ path: join(OUT, "design-studio-magic-layers.png") });
    await q.keyboard.press("Control+z"); await q.waitForTimeout(900);
    const du = await doc(q); check("one undo restores the original image layer", du.layers.length === n0 && du.layers.some((l) => l.type === "image" && !l.provenance?.note));
  }
  // Licences page: reachable from the footer, shows the verbatim notices, back returns to the editor
  {
    await q.getByRole("button", { name: "Licences" }).click();
    const lp = q.getByTestId("design-licences"); await lp.waitFor();
    const txt = await lp.innerText();
    check("Licences page names SKLUBS as owner and lists Canvix, Konva, react-konva", /propriété de SKLUBS/.test(txt) && ["Canvix", "Konva", "react-konva"].every((n) => txt.includes(n)));
    check("Licences page carries the upstream copyright holders", /Ashiq Hussain Mir/.test(txt) && /Anton Lavrenov/.test(txt));
    await lp.locator("details summary").first().click();
    check("full MIT text is readable", /Permission is hereby granted/.test(await lp.locator("pre").first().innerText()));
    check("editor canvas is replaced by the page, not stacked", !(await q.locator('[data-testid="design-studio"] canvas').first().isVisible()));
    await q.screenshot({ path: join(OUT, "design-studio-licences.png") });
    await lp.getByRole("button", { name: "Retour à l’éditeur" }).click();
    check("back returns to the editor with the document intact", await q.locator('[data-testid="design-studio"] canvas').first().isVisible() && (await doc(q)).layers.length > 0);
  }
  const fmt = q.getByLabel("Format de la page"); await fmt.selectOption("1080x1920"); await q.waitForTimeout(900);
  const d4 = await doc(q); check("format change to story 1080x1920", d4.width === 1080 && d4.height === 1920);
  await c3.close();
} finally { await browser.close(); await server.close(); }
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`); writeFileSync(join(OUT, "design-studio-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
process.exit(failed.length ? 1 : 0);
