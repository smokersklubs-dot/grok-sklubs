// From the repository root, run node web/scripts/check-adaptive.mjs [--all].
// --all also requires Playwright WebKit and Firefox. SKLUBOT_SHOTS is optional.
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { strict as assert } from "node:assert";
const root = fileURLToPath(new URL("../../", import.meta.url));
const req = createRequire(import.meta.url);
const { createServer } = req("vite");
const pw = req("playwright");
const server = await createServer({
  root: join(root, "web"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
await server.listen();
const dir = process.env.SKLUBOT_SHOTS;
if (dir) mkdirSync(dir, { recursive: true });
const all = [];
// Widths are CSS pixels. Playwright emulation does not certify physical devices.
const devices = {
  chromium: [
    [320, 568],
    [360, 800],
    [390, 844],
    [412, 915],
    [432, 960],
    [600, 801],
    [720, 900],
    [768, 1024],
    [844, 390],
    [932, 430],
    [1024, 768],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ],
  webkit: [
    [320, 568],
    [375, 667],
    [390, 844],
    [402, 874],
    [440, 956],
    [844, 390],
    [768, 1024],
    [820, 1180],
    [1194, 834],
    [1512, 982],
  ],
  firefox: [
    [360, 740],
    [768, 1024],
    [1366, 768],
    [1920, 1080],
  ],
};
if (!process.argv.includes("--all")) {
  delete devices.webkit;
  delete devices.firefox;
}
const errors = [];
try {
  for (const [engine, list] of Object.entries(devices)) {
    const browser = await pw[engine].launch();
    try {
      for (const [w, h] of list) {
        const touch = w < 1200;
        const name = engine + "-" + w;
        const context = await browser.newContext({
          viewport: { width: w, height: h },
          hasTouch: touch,
          ...(engine === "firefox" ? {} : { isMobile: touch }),
          locale: "fr-FR",
          reducedMotion: "reduce",
        });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(7500);
          page.on("pageerror", (error) =>
            errors.push(name + " " + error.message.slice(0, 120)),
          );
          const dark = all.length % 2 === 0;
          const extra =
            w === 320
              ? "&long=1&running=1"
              : w === 360
                ? "&running=tasks"
                : w === 432
                  ? "&fail=1"
                  : w === 600
                    ? "&long=1&math=1"
                    : "";
          await page.goto(
            server.resolvedUrls.local[0] +
              "?dev=gallery&embed=1&lang=fr&test=1&section=chat&theme=" +
              (dark ? "dark" : "light") +
              extra,
          );
          await page
            .locator(".composer-model")
            .first()
            .waitFor({ timeout: 30000 });
          await page.waitForTimeout(430);
          const info = await page.evaluate(() => {
            const q = (s) => document.querySelector(s);
            const bad = [];
            for (const sel of [
              ".main.chat",
              ".chat-head",
              ".work-context",
              ".transcript",
              ".composer-wrap",
              ".composer-meta",
              ".composer",
              ".sidebar-top",
              ".thinking",
            ]) {
              const e = q(sel);
              if (e && e.scrollWidth - e.clientWidth > 2)
                bad.push([sel, e.scrollWidth - e.clientWidth]);
            }
            const r = q(".composer").getBoundingClientRect();
            const h = q(".chat-head").getBoundingClientRect();
            const a = q(".bot-pill").getBoundingClientRect();
            const b = q(".chat-head-right").getBoundingClientRect();
            if (a.right > b.left + 2)
              bad.push(["botOverlap", a.right - b.left]);
            if (q(".sidebar-brand") && q(".sidebar-top-actions")) {
              const s = q(".sidebar-brand img").getBoundingClientRect(),
                t = q(".sidebar-top-actions").getBoundingClientRect();
              if (s.right > t.left + 1)
                bad.push(["logoOverlap", s.right - t.left]);
            }
            return {
              bad,
              visible: q(".transcript").clientHeight,
              controls: q(".composer-wrap").clientHeight,
              width: document.documentElement.scrollWidth,
              bottom: Math.round(r.bottom),
              font: getComputedStyle(q(".composer-input")).fontSize,
            };
          });
          all.push({ engine, w, h, dark, ...info });
          if (
            dir &&
            [
              "chromium-320",
              "chromium-360",
              "chromium-390",
              "chromium-432",
              "chromium-844",
              "chromium-1440",
              "chromium-768",
              "webkit-402",
              "webkit-440",
              "webkit-1194",
              "firefox-1366",
            ].includes(name)
          )
            await page.screenshot({ path: join(dir, name + ".png") });
          assert.equal(info.width, w);
          assert(info.bottom <= h + 1);
          assert(info.visible > 85);
          assert(parseFloat(info.font) >= 16);
          if (info.bad.length)
            errors.push(name + " " + JSON.stringify(info.bad));
          if ([390, 768, 1440, 1366, 402, 360].includes(w)) {
            const summary = page.locator(".work-summary").first();
            await summary.click();
            await page.locator(".work-controls .link").last().click();
            await summary.focus();
            await page.keyboard.press("Escape");
            assert.equal(await summary.getAttribute("aria-expanded"), "false");
            const more = page.locator(".msg-more").last();
            await more.click();
            const panel = page.locator(".msg-tools:visible").last();
            await panel.waitFor();
            assert((await panel.locator("button").count()) > 1);
            if (dir && w === 390)
              await page.screenshot({ path: join(dir, name + "-more.png") });
            const confirm = panel
              .locator(".msg-action")
              .filter({ has: page.locator("svg") });
            assert((await confirm.count()) >= 3);
            assert(
              await panel.evaluate(
                (el) => el.scrollWidth <= el.clientWidth + 1,
              ),
            );
            await panel.locator("button").first().focus();
            await page.keyboard.press("Escape");
            assert.equal(await more.getAttribute("aria-expanded"), "false");
            await page.locator(".composer-input").first().fill("Mon brouillon");
            await page.setViewportSize({ width: h, height: w });
            await page.waitForTimeout(100);
            assert.equal(
              await page.locator(".composer-input").first().inputValue(),
              "Mon brouillon",
            );
            await page.setViewportSize({ width: w, height: h });
            if (w === 390 && engine === "chromium") {
              await page.locator(".composer-input").first().focus();
              const keyboard = await page.evaluate(() => {
                const v = window.visualViewport;
                Object.defineProperty(v, "height", {
                  configurable: true,
                  value: 430,
                });
                v.dispatchEvent(new Event("resize"));
                return document
                  .querySelector(".composer")
                  .getBoundingClientRect().bottom;
              });
              assert(keyboard <= 431, "keyboard covers text " + keyboard);
              await page.locator(".composer-input").first().blur();
              assert(
                await page
                  .locator(".shell")
                  .evaluate(
                    (el) => !el.style.getPropertyValue("--chat-visible-height"),
                  ),
              );
            }
          }
          if (w === 320 || w === 390) {
            await page.goto(
              server.resolvedUrls.local[0] +
                "?dev=gallery&embed=1&lang=fr&section=createbot",
            );
            await page.locator(".create-preview").waitFor();
            assert(
              await page
                .locator(".modal-body")
                .first()
                .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
              "create bot overflow",
            );
            if (dir)
              await page.screenshot({ path: join(dir, name + "-create.png") });
          }
          if (w === 432)
            assert(
              await page.locator(".work-controls .link").first().isVisible(),
            );
        } catch (e) {
          errors.push(name + " " + e.message.slice(0, 200));
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
    console.log(
      engine,
      all.filter((t) => t.engine === engine).length,
      "problems",
      errors.slice(-3),
    );
  }
} finally {
  await server.close();
}
if (dir)
  writeFileSync(
    join(dir, "matrix.json"),
    JSON.stringify({ all, errors }, null, 2),
  );
console.log("Checked", all.length, "layouts", errors);
if (errors.length || all.length !== Object.values(devices).flat().length)
  process.exitCode = 1;
