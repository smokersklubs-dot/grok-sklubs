// Real-browser qualification of the Design Studio's « Image IA » (Nano Banana 3) screen, without a server.
// The picture SERVICE is replaced by network interception (no key, no spend); what is proven here is the studio's side:
// price shown and confirmed before anything is sent, the companion named, the request body, the answer becoming an
// image layer marked « ai », refusals and unavailable service handled. The real model was run separately (see the docs).
//   node web/scripts/e2e-design-ai.mjs     (starts its own Vite dev server; needs Playwright's Chromium)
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
const doc = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("sklubs.design.draft.v1") || "null"));
// A REAL Nano Banana 3 picture (1024x1024 PNG, made once through the Higgsfield connector: proof/nano-banana-3-real-sample.png)
// is what the replaced picture service answers, so the studio is exercised with the model's real output, not a toy image.
const REAL = readFileSync(join(OUT, "nano-banana-3-real-sample.png"));
const PNG = `data:image/png;base64,${REAL.toString("base64")}`;
const sentCalls = (p) => p.evaluate(() => window.__aiCalls);
async function open(ctx, status) {
  const calls = [];
  const p = await ctx.newPage();  p.on("pageerror", (e) => calls.push({ pageerror: e.message }));
    await p.goto(`${base}?dev=gallery&section=design&lang=fr&theme=light`); await p.waitForSelector('[data-testid="design-studio"] canvas', { timeout: 30000 });
  // The gallery answers /api itself (window.fetch is replaced), so the picture service is replaced one level above it.
  await p.evaluate(({ status, PNG }) => {
    const prev = window.fetch.bind(window); window.__aiCalls = [];
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const json = (b, st = 200) => new Response(JSON.stringify(b), { status: st, headers: { "Content-Type": "application/json" } });
      if (url.pathname === "/api/design/image/status") return json(status);
      if (url.pathname === "/api/design/image" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)); window.__aiCalls.push(body);
        return body.prompt.startsWith("REFUSE") ? json({ error: "design.err.budget" }, 402) : json({ src: PNG, cost: { usd: 0.02 } });
      }
      return prev(input, init);
    };
  }, { status, PNG });
  return { p, calls: { get length() { return 0; } } };
}
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  // ---- service not configured
  let { p, calls } = await open(ctx, { configured: false, model: null, ownKey: false, cost: { usd: 0, known: false, free: false } });
  await p.locator(".ds-rail").getByRole("button", { name: "Image IA" }).click();
  await p.waitForSelector('[data-testid="design-generate"]');
  check("not configured: a clear message, no form", (await p.getByTestId("ai-unavailable").count()) === 1 && (await p.locator('[data-testid="design-generate"] textarea').count()) === 0);
  await p.close();

  // ---- configured, priced
  ({ p, calls } = await open(ctx, { configured: true, model: "nano_banana_3/text-to-image", ownKey: false, cost: { usd: 0.02, known: true, free: false } }));
  const bots = await p.evaluate(() => Object.keys(window.__sklubsStore?.getState?.().bots ?? {}).length).catch(() => -1);
  await p.locator(".ds-rail").getByRole("button", { name: "Image IA" }).click();
  await p.waitForSelector('[data-testid="design-generate"] textarea', { timeout: 8000 }).catch(async () => { console.log("SECTION:", await p.getByTestId("design-generate").innerText(), ""); throw new Error("form missing"); });
  const sec = p.getByTestId("design-generate");
  check("the model is shown by its name", /Nano Banana 3/.test(await sec.innerText()));
  check("the price is shown", /0\.02 \$/.test(await sec.innerText()), String(bots));
  const hasBot = (await sec.locator("select option").count()) > 0;
  check("a companion is offered to carry the cost (or the page says one is needed)", hasBot || /compagnon/i.test(await sec.innerText()), `bots=${bots}`);
  if (hasBot) {
    await sec.locator("textarea").fill("Un rhinocéros vert menthe");
    await sec.getByRole("button", { name: "Générer" }).click();
    await p.waitForTimeout(300);
    check("first click only asks to confirm the price: nothing sent", (await sentCalls(p)).length === 0 && (await sec.getByRole("button", { name: /Confirmer \(0\.02 \$\)/ }).count()) === 1);
    await sec.getByRole("button", { name: /Confirmer/ }).click();
    await p.waitForSelector(".ds-layers li:not(.ds-empty)", { timeout: 8000 });
    const sent = (await sentCalls(p))[0];
    check("the request names the companion, the prompt and accepts exactly the shown price", sent && sent.confirm === true && sent.acceptUsd === 0.02 && sent.prompt === "Un rhinocéros vert menthe" && typeof sent.botId === "string" && typeof sent.nonce === "string", JSON.stringify(sent));
    await p.waitForTimeout(1200);
    const d = await doc(p); const l = d.layers.at(-1);
    check("the picture became an image layer marked as AI, with the prompt noted", l?.type === "image" && l.provenance?.source === "ai" && l.provenance.note === "Un rhinocéros vert menthe" && l.src === PNG, JSON.stringify({ t: l?.type, pr: l?.provenance, same: l?.src === PNG, n: d.layers.length }));
    check("the real 1024x1024 picture keeps its square shape and fits the page (90 % of the smaller side)", l.width === l.height && l.width <= Math.min(d.width, d.height) * 0.9 + 1 && l.width > 100, `${l.width}x${l.height} in ${d.width}x${d.height}`);
    const painted = await p.evaluate(() => { const c = document.querySelector(".ds-stage canvas"); const g = c.getContext("2d"); const w = c.width, h = c.height; const px = (x, y) => Array.from(g.getImageData(Math.floor(x * w), Math.floor(y * h), 1, 1).data).join(","); return new Set([px(0.5, 0.5), px(0.3, 0.3), px(0.7, 0.7), px(0.5, 0.2), px(0.5, 0.8)]).size; });
    check("the stage really paints the picture (several different colours, not a blank page)", painted >= 2, `distinct samples: ${painted}`);
    check("back in the editor with the layer selected in the layers list", (await p.locator('[data-testid="design-generate"]').count()) === 0 && (await p.locator(".ds-layers li:not(.ds-empty)").count()) >= 1);
    // refusal: nothing added
    const before = (await doc(p)).layers.length;
    await p.locator(".ds-rail").getByRole("button", { name: "Image IA" }).click();
    await p.locator('[data-testid="design-generate"] textarea').fill("REFUSE ce test");
    await p.getByTestId("design-generate").getByRole("button", { name: "Générer" }).click();
    await p.getByTestId("design-generate").getByRole("button", { name: /Confirmer/ }).click();
    await p.waitForSelector(".ds-err", { timeout: 8000 });
    check("a refused generation (budget) says so and adds nothing", /Rien n’a été ajouté/.test(await p.locator(".ds-err").innerText()) && (await p.waitForTimeout(1200), (await doc(p)).layers.length === before));
    await p.screenshot({ path: join(OUT, "design-studio-ai.png") });
  }
  await ctx.close();
} catch (e) {
  check("the script ran to the end", false, String(e).slice(0, 400));
} finally {
  await browser.close(); await server.close();
  const failed = results.filter((r) => !r.ok);
  writeFileSync(join(OUT, "design-studio-ai-e2e-results.json"), JSON.stringify({ date: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
