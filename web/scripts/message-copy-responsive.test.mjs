import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";
let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

test("a table remains copyable without scrolling through clipped content at 360 and 390 px touch widths", { skip, timeout: 90000 }, async t => {
  const { createServer } = await import("vite");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  t.after(() => server.close());
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const base = server.resolvedUrls.local[0];
  const css = ["../src/styles/chat.css", "../src/components/ReplyAction.css"].map(p => readFileSync(new URL(p, import.meta.url), "utf8")).join("\n");
  for (const width of [360,390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    try {
      const rows = Array.from({length:60}, (_,i)=>`<tr><td>row${i}</td><td>value${i}</td></tr>`).join("");
      await page.route(`${base}copy-fixture`, r => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><main class="md"><div class="md-table md-folded"><table><tbody>${rows}</tbody></table></div></main>` }));
      await page.goto(`${base}copy-fixture`);
      await page.evaluate(async () => {
        Object.defineProperty(navigator,"clipboard",{configurable:true,value:{write: async items=> {window.__copied=await(await items[0].getType("text/plain")).text();},writeText: async text=> {window.__copied=text;}}});
        const { addCopyButtons } = await import("/src/lib/messagecopy.ts");
        addCopyButtons(document.querySelector("main"));
      });
      const button = page.getByRole("button", { name: "Copy table" });
      assert.equal(await button.count(),1);
      const box = await button.boundingBox(), table = await page.locator(".md-table").boundingBox();
      assert.ok(box.height >= 44 && box.y >= table.y && box.y + box.height <= table.y + table.height);
      assert.equal(await page.locator(".md-table").evaluate(el=>el.scrollTop),0);
      await button.tap();
      await page.waitForFunction(()=>window.__copied?.includes("row59\tvalue59"));
      assert.equal(await page.locator(".md-table").evaluate(el=>el.scrollTop),0, "no script-only scroll into folded content");
      assert.ok(!(await page.evaluate(()=>window.__copied)).includes("Copy table"));
    } finally { await ctx.close(); }
  }
});
