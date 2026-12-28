// Real UsageKeysBlock with an API fixture: a bounded table remains usable on a phone, including from the keyboard.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { horizontalOverflow } from "./responsive-rule.mjs";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium, browser, why = "Playwright is not installed";
try { ({ chromium } = await import("playwright")); } catch { /* Optional outside CI. */ }
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); }
  catch (error) { why = `Chromium did not start (${error.message.split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);
after(async () => { await browser?.close(); });
const NO_EXEMPTIONS = ".no-extra-scroll-exemptions";

test("usage by key: phone table is bounded, named and keyboard-scrollable to its final column", { skip, timeout: 120_000 }, async context => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-usage-keys-responsive-"));
  let server;
  context.after(async () => { await server?.close(); await rm(cacheDir, { recursive: true, force: true }); });
  const entry = "/usage-keys-responsive-regression.mjs";
  server = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "usage-keys-responsive-regression", enforce: "pre",
    resolveId(id) { return id === entry ? `\0${entry}` : undefined; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { UsageKeysBlock } from "/src/components/UsageKeys.tsx";
        import { UsageCapsBlock } from "/src/components/UsageCaps.tsx";
        import { ComputerHoursBlock } from "/src/components/ComputerHours.tsx";
        import { useStore } from "/src/store.ts";
        import { setLocale } from "/src/i18n/index.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/panels.css";
        const parameters = new URLSearchParams(location.search);
        await setLocale(parameters.get("lang") === "en" ? "en" : "fr");
        document.documentElement.dataset.theme = parameters.get("theme") || "light";
        const h = React.createElement;
        const view = parameters.get("view");
        const Component = view === "caps" ? UsageCapsBlock : view === "hours" ? ComputerHoursBlock : UsageKeysBlock;
        if (view === "hours") useStore.setState({ computer: { kind: "linux" } });
        createRoot(document.getElementById("root")).render(h(React.StrictMode, null,
          h("main", { style: { maxWidth: 720, padding: 26, margin: "auto" } },
            h("h1", null, "Usage — API fixture"),
            h("button", { type: "button" }, "Before table"),
            h(Component),
            h("button", { type: "button" }, "After table"),
            h("button", { type: "button", onClick: () => useStore.setState(s => ({ usageTick: s.usageTick + 1 })) }, "Refresh usage"))));
      `;
    },
    configureServer(vite) {
      vite.middlewares.use("/__usage_keys_responsive", async (_request, response) => {
        response.setHeader("content-type", "text/html");
        response.end(await vite.transformIndexHtml("/__usage_keys_responsive", `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Usage table regression</title></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await server.listen();
  const rows = [
    { model: "nvidia/nemotron-3-ultra-550b-a55b:free", key: "@server-free", turns: 42, inputTokens: 120_000, outputTokens: 9_000, costUsd: 0 },
    { model: "deepseek-chat", key: "Travail", turns: 18, inputTokens: 80_000, outputTokens: 6_000, costUsd: 0.31 },
    { model: "claude-sonnet-5-5", key: "@server", turns: 5, inputTokens: 30_000, outputTokens: 2_000, costUsd: 0.08 },
  ];
  const shotDirectory = process.env.SKLUBOT_UI_AUDIT_SHOTS;
  if (shotDirectory) { assert(isAbsolute(shotDirectory)); await mkdir(shotDirectory, { recursive: true }); }
  for (const width of [360, 390]) for (const [lang, theme] of [["fr", "light"], ["en", "dark"]]) {
    const page = await browser.newPage({ viewport: { width, height: 740 }, locale: lang === "fr" ? "fr-FR" : "en-US" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/**", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({ rows, switches: [] }) }));
    try {
      await page.goto(`${server.resolvedUrls.local[0]}__usage_keys_responsive?lang=${lang}&theme=${theme}`, { waitUntil: "networkidle" });
      const region = page.getByRole("region", { name: lang === "fr" ? "Par modèle et par clé" : "By model and key", exact: true });
      await region.waitFor();
      const dimensions = await region.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: innerWidth, scroll: element.scrollWidth, client: element.clientWidth, position: element.scrollLeft };
      });
      assert(dimensions.left >= 0 && dimensions.right <= width, "the scrolling frame fits the phone");
      assert(dimensions.scroll > dimensions.client, "fixture really exercises horizontal scrolling");
      assert.equal(await region.locator("tbody tr").count(), 3);
      assert.equal(await region.locator("tbody tr").first().locator("th, td").count(), 4, "no column was removed");
      const result = await page.evaluate(horizontalOverflow, NO_EXEMPTIONS);
      assert(result.scrollWidth <= result.vw, "the page itself never scrolls horizontally");
      assert.deepEqual(result.out, [], "the same responsive guard accepts the proven scrolling table");
      assert.equal(await region.evaluate(element => element.scrollLeft), dimensions.position, "the guard restores the reader's scroll position");
      if (shotDirectory) await page.screenshot({ path: join(shotDirectory, `usage-keys-${width}-${lang}-${theme}-start.png`), fullPage: true });

      await page.getByRole("button", { name: "Before table", exact: true }).click();
      await page.keyboard.press("Tab");
      assert(await region.evaluate(element => element === document.activeElement), "the actual component provides keyboard focus");
      for (let press = 0; press < 16; press++) await page.keyboard.press("ArrowRight");
      // Native keyboard scrolling may still be animating when the rounded scrollWidth is within one pixel.
      // Fractional cell bounds can remain clipped then; wait for the same actual geometry we assert, not a proxy.
      const finalColumnVisible = element => {
        if (!element || element.scrollLeft < element.scrollWidth - element.clientWidth - 1) return false;
        const box = element.getBoundingClientRect();
        const left = box.left + element.clientLeft, right = left + element.clientWidth;
        const rows = [...element.querySelectorAll("tr")];
        return rows.length > 0 && rows.every(row => {
          const cell = row.lastElementChild.getBoundingClientRect();
          return cell.width > 0 && cell.left >= left - 1 && cell.right <= right + 1;
        });
      };
      const frame = await region.elementHandle();
      try {
        await page.waitForFunction(finalColumnVisible, frame);
        assert(await region.evaluate(finalColumnVisible), "all final-column cells are visible after keyboard scrolling");
      } finally { await frame.dispose(); }
      if (shotDirectory) await page.screenshot({ path: join(shotDirectory, `usage-keys-${width}-${lang}-${theme}-end.png`), fullPage: true });
      await page.keyboard.press("Tab");
      assert(await page.getByRole("button", { name: "After table", exact: true }).evaluate(element => element === document.activeElement), "the table does not trap keyboard focus");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }

  await context.test("usage keys show a failed read, retry, and retain the last known figures during a failed refresh", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15000);
    let fail = true, reads = 0;
    await page.route("**/api/usage/keys", route => {
      reads++;
      return fail ? route.fulfill({ status: 503, json: { error: "Consommation indisponible." } })
        : route.fulfill({ json: { rows, switches: [] } });
    });
    try {
      await page.goto(server.resolvedUrls.local[0] + "__usage_keys_responsive?lang=fr");
      const alert = page.getByRole("alert").filter({ hasText: "Consommation indisponible." });
      await alert.waitFor();
      const retry = page.getByRole("button", { name: "Réessayer", exact: true });
      fail = false; await retry.click();
      const table = page.getByRole("region", { name: "Par modèle et par clé", exact: true });
      await table.waitFor();
      await alert.waitFor({ state: "hidden" });
      fail = true; await page.getByRole("button", { name: "Refresh usage" }).click();
      await alert.waitFor();
      assert.equal(await table.locator("tbody tr").count(), 3, "a read failure must not discard the last known data");
      fail = false; await retry.click();
      await alert.waitFor({ state: "hidden" });
      assert.equal(await table.locator("tbody tr").count(), 3);
      assert(reads >= 4);
    } finally { await page.close(); }
  });

  await context.test("usage caps recover without reopening settings and keep existing controls during a failed refresh", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15000);
    const data = { timezone: "UTC", budget: { usd: null, spentUsd: 0, resetAt: 0 }, account: { today: { usd: 0, tokens: 0 }, month: { usd: 0, tokens: 0 }, caps: [] }, bots: [] };
    let fail = true;
    await page.route("**/api/usage/caps", route => fail
      ? route.fulfill({ status: 503, json: { error: "Plafonds indisponibles." } }) : route.fulfill({ json: data }));
    try {
      await page.goto(server.resolvedUrls.local[0] + "__usage_keys_responsive?lang=fr&view=caps");
      const alert = page.getByRole("alert").filter({ hasText: "Plafonds indisponibles." });
      const heading = page.getByRole("heading", { name: "Plafonds du compte", exact: true });
      await alert.waitFor();
      fail = false; await page.getByRole("button", { name: "Réessayer", exact: true }).click();
      await heading.waitFor(); await alert.waitFor({ state: "hidden" });
      fail = true; await page.getByRole("button", { name: "Refresh usage" }).click(); await alert.waitFor();
      assert(await heading.isVisible(), "existing controls remain available");
      fail = false; await page.getByRole("button", { name: "Refresh usage" }).click();
      await alert.waitFor({ state: "hidden" }); assert(await heading.isVisible());
    } finally { await page.close(); }
  });

  await context.test("computer hours preserve an unfinished cap and show the actual saved value", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15000);
    let fail = true, value = 15, used = 3, writes = [];
    const snapshot = () => ({ month: "2026-12", usedHours: used, ownCapHours: value, capHours: value, operatorCapHours: null, reached: false });
    await page.route("**/api/usage/computer-hours", route => {
      if (route.request().method() === "PUT") {
        writes.push(route.request().postDataJSON());
        value = writes.at(-1).hours;
        return route.fulfill({ json: snapshot() });
      }
      return fail ? route.fulfill({ status: 503, json: { error: "Heures indisponibles." } }) : route.fulfill({ json: snapshot() });
    });
    try {
      await page.goto(server.resolvedUrls.local[0] + "__usage_keys_responsive?lang=fr&view=hours");
      const alert = page.getByRole("alert").filter({ hasText: "Heures indisponibles." });
      await alert.waitFor(); fail = false; await page.getByRole("button", { name: "Réessayer", exact: true }).click();
      const field = page.getByLabel("Plafond d'heures d'ordinateur", { exact: true });
      await field.waitFor(); assert.equal(await field.inputValue(), "15");
      await field.fill("42");
      used = 7; await page.getByRole("button", { name: "Refresh usage" }).click();
      await page.getByRole("progressbar").waitFor();
      await page.waitForFunction(() => document.querySelector(".chours .cap-figure")?.textContent?.includes("7"));
      assert.equal(await field.inputValue(), "42", "refresh must not erase the draft");
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await page.getByText("Enregistré", { exact: true }).waitFor();
      assert.deepEqual(writes, [{ hours: 42 }]);
      assert.equal(await field.inputValue(), "42");
      assert(await page.getByRole("button", { name: "Enregistrer", exact: true }).isDisabled());
    } finally { await page.close(); }
  });
});

test("responsive guard still rejects hidden table overflow, oversized frames and clipped final columns", { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  const table = '<table style="width:600px;table-layout:fixed"><tr><td>A</td><td>B</td><td>C</td><td>Final column</td></tr></table>';
  const check = async (style, contents = table) => {
    await page.setContent(`<body style="margin:0;padding:16px"><div class="table-wrap" style="width:280px;overflow-x:auto;${style}">${contents}</div></body>`);
    return page.evaluate(horizontalOverflow, NO_EXEMPTIONS);
  };
  try {
    assert.deepEqual((await check("")).out, [], "a real scrolling frame passes");
    assert((await check("overflow-x:hidden")).out.length > 0, "hidden overflow cannot gain the exemption");
    assert((await check("width:420px")).out.length > 0, "a scrolling frame outside the viewport fails");
    assert((await check("", `<div style="width:240px;overflow:hidden">${table}</div>`)).out.length > 0, "a clipped final column remains a failure");
    await page.setContent(`<body style="margin:0;padding:16px"><div style="width:240px;overflow:hidden"><div class="table-wrap" style="width:280px;overflow:auto">${table}</div></div></body>`);
    assert((await page.evaluate(horizontalOverflow, NO_EXEMPTIONS)).out.length > 0, "an outer clipped ancestor also remains a failure");
  } finally { await page.close(); }
});
