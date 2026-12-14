// Real end-to-end: Magic Layers inside the Design Studio (the studio of main), real server, fictional picture.
//   server: DATA_DIR=<tmp> SESSION_SECRET=… NO_SCHEDULER=1 COMPUTER=browser PORT=8787 PUBLIC_URL=http://127.0.0.1:5199 npx tsx server/src/index.ts
//           with an account alice@example.test / alice-password-12
//   then:   PW_CHROMIUM=/opt/pw-browsers/chromium node web/scripts/e2e-design-magic.mjs   (starts its own Vite on :5199)
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/creative-graphics/proof"); mkdirSync(OUT, { recursive: true });
process.env.API_TARGET ??= "http://127.0.0.1:8787";
const server = await createServer({ root: ROOT, logLevel: "error", server: { host: "127.0.0.1", port: 5199, strictPort: true } });
await server.listen();
const base = "http://127.0.0.1:5199";
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const results = []; const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra }); console.log(ok ? "PASS" : "FAIL", name, extra); };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
const api = async (method, path, data) => { const r = await ctx.request.fetch(`${base}/api${path}`, { method, data, headers: { origin: base } }); let j = null; try { j = await r.json(); } catch {} return { status: r.status(), json: j }; };
try {
  const login = await ctx.request.post(`${base}/api/auth/login`, { data: { email: "alice@example.test", password: "alice-password-12" }, headers: { origin: base } });
  if (!login.ok()) throw new Error("login " + login.status());
  for (const d of (await api("GET", "/design/docs")).json.designs ?? []) await api("DELETE", `/design/docs/${d.id}`);
  const page = await ctx.newPage(); await page.goto(base); await page.waitForTimeout(1500);
  // fictional picture: blue sky, red disc, yellow bar
  const src = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 200; c.height = 150; const x = c.getContext("2d"); x.fillStyle = "#1e3cb4"; x.fillRect(0, 0, 200, 150); x.fillStyle = "#c81e28"; x.beginPath(); x.arc(100, 60, 35, 0, 7); x.fill(); x.fillStyle = "#f0d228"; x.fillRect(20, 120, 160, 20); return c.toDataURL("image/png"); });
  const node = (id, type, o) => ({ id, type, name: id, x: 0, y: 0, w: 100, h: 100, rotation: 0, opacity: 1, fill: "#d9d4f5", stroke: "transparent", strokeWidth: 0, radius: 0, ...o });
  const doc = { v: 1, width: 1080, height: 1080, pages: [{ id: "p1", name: "Page 1", background: "#ffffff", nodes: [node("t1", "text", { text: "Titre", fontSize: 48, w: 400, h: 80, x: 300, y: 40 }), node("img1", "image", { name: "Photo fictive", x: 200, y: 300, w: 600, h: 450, src })] }] };
  const made = await api("POST", "/design/docs", { title: "Magic test", studio: "graphic", doc });
  check("design created through the studio's own API", made.status === 200 && made.json?.design?.id, String(made.status));
  const id = made.json.design.id;
  await page.goto(base); await page.waitForTimeout(1500);
  await page.keyboard.press("Control+k"); await page.waitForTimeout(400);
  const pal = page.getByRole("dialog").first(); await page.keyboard.type("design"); await page.waitForTimeout(500); await page.keyboard.press("Enter");
  await page.getByText("Magic test").first().waitFor({ timeout: 20000 });
  await page.getByText("Magic test").first().click();
  await page.locator(".ds-editor").first().waitFor({ timeout: 20000 });
  await page.screenshot({ path: join(OUT, "main-studio-before.png") });
  // select the image through the layers panel
  await page.locator(".ds-layers-card").getByText("Photo fictive").first().click();
  check("image selected: Magic Layers panel visible", await page.getByTestId("design-magic").isVisible());
  await page.getByRole("button", { name: "Séparer en calques" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".ds-layers-card li, .ds-layers-card [role=listitem], .ds-layers-card button").length > 3, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const zoneNames = await page.locator(".ds-layers-card").getByText(/^Zone \d/).count();
  check("split created 3 zone layers in the layers panel", zoneNames === 3, String(zoneNames));
  check("the original image layer is gone", (await page.locator(".ds-layers-card").getByText("Photo fictive").count()) === 0);
  await page.screenshot({ path: join(OUT, "main-studio-magic-layers.png") });
  await page.keyboard.press("Control+s"); await page.waitForTimeout(1500);
  const saved = (await api("GET", `/design/docs/${id}`)).json.design;
  const nodes = saved.doc.pages[0].nodes;
  check("saved on the server: text kept, 3 image zones with PNG data", nodes.length === 4 && nodes.filter((n) => n.type === "image" && /^data:image\/png;base64,/.test(n.src)).length === 3, `${nodes.length} nodes, v${saved.version}`);
  check("zones keep the image's place (first zone box inside the source box)", nodes.filter((n) => n.type === "image").every((n) => n.x >= 199 && n.y >= 299 && n.x + n.w <= 801 && n.y + n.h <= 751));
  await page.keyboard.press("Control+z"); await page.waitForTimeout(600);
  check("one undo brings the image back", (await page.locator(".ds-layers-card").getByText("Photo fictive").count()) === 1 && (await page.locator(".ds-layers-card").getByText(/^Zone \d/).count()) === 0);
} finally { await browser.close(); await server.close(); }
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`);
writeFileSync(join(OUT, "main-studio-magic-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
process.exit(failed.length ? 1 : 0);
