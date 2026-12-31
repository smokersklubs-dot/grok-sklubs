import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium));
let browser, bundle;

// Exercise the shipped component, noVNC and the existing retry hook. Only the RFB peer is
// synthetic, using the same raw channel as the touch tests. No Docker or external service.
before(async () => {
  if (skip) return;
  const { build, normalizePath } = await import("vite");
  const entry = normalizePath(fileURLToPath(new URL("../live-screen-test.mjs", import.meta.url)));
  const result = await build({
    root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "error", publicDir: false,
    build: { write: false, minify: false, lib: { entry, name: "ScreenFixture", formats: ["iife"] } },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [{
      name: "live-screen-fixture",
      resolveId(id) { if (normalizePath(id) === entry) return entry; },
      load(id) {
        if (id !== entry) return;
        return `
          import React from "react";
          import { createRoot } from "react-dom/client";
          import { LiveScreen } from "/src/components/LiveScreen.tsx";
          import { useLiveReconnect } from "/src/lib/liveReconnect.ts";
          import { createFakeVnc } from "/src/dev/fakeVnc.ts";
          const mode = window.mode;
          const events = window.events = [];
          function channel() {
            events.push("open");
            if (mode === "throw") throw new Error("fixture constructor failure");
            const ch = createFakeVnc();
            if (mode === "silent" || (mode === "recover" && events.length === 1)) ch.send = () => {};
            if (mode === "refused") ch.send = () => {
              // No security types, empty reason: noVNC emits securityfailure and disconnect.
              setTimeout(() => ch.onmessage?.({ data: new Uint8Array([0, 0, 0, 0, 0]).buffer }), 0);
            };
            return ch;
          }
          function Viewer() {
            const retry = useLiveReconnect("test", () => events.push("fallback"));
            return React.createElement(LiveScreen, {
              key: retry.key, channel, botId: "test", control: true, label: "screen",
              onAuthRefused: () => events.push("refused"),
              onConnect: () => { events.push("connect"); retry.connected(); },
              onClose: () => { events.push("close"); retry.dropped(); }
            });
          }
          const root = createRoot(document.getElementById("root"));
          window.dispose = () => root.unmount();
          root.render(React.createElement(Viewer));
        `;
      },
    }],
  });
  bundle = [result].flat()[0].output.find(item => item.type === "chunk" && item.isEntry).code;
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
});
after(async () => { await browser?.close(); });

for (const mode of ["silent", "recover", "refused", "throw", "dispose"]) {
  test("live viewer handshake: " + mode, { skip, timeout: 30000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    try {
      await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
      await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
      await page.route("http://127.0.0.1/fixture", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }));
      await page.goto("http://127.0.0.1/fixture");
      await page.evaluate(m => { window.mode = m; }, mode);
      await page.addScriptTag({ content: bundle });
      const events = () => page.evaluate(() => window.events);
      // Step the paused clock while observing the real React/noVNC event
      // sequence. Do not jump past a retry before React has mounted its peer,
      // or depend on a requestAnimationFrame poll on a loaded CI runner.
      const advanceUntil = async (expected, budget = 4000) => {
        for (let elapsed = 0; elapsed <= budget; elapsed += 100) {
          const observed = await events();
          assert.deepEqual(observed, expected.slice(0, observed.length));
          if (observed.length === expected.length) return;
          if (elapsed < budget) await page.clock.runFor(100);
        }
        assert.deepEqual(await events(), expected, "event sequence must complete within the clock budget");
      };
      if (mode === "refused") {
        await advanceUntil(["open", "refused"]);
        await page.clock.fastForward(20000);
        assert.deepEqual(await events(), ["open", "refused"]);
      } else if (mode === "dispose") {
        await advanceUntil(["open", "connect"]);
        await page.evaluate(() => window.dispose());
        await page.clock.fastForward(20000);
        assert.deepEqual(await events(), ["open", "connect"]);
      } else {
        const expected = [];
        for (let attempt = 1; attempt <= 3; attempt++) {
          expected.push("open");
          if (mode !== "throw") {
            await advanceUntil(expected);
            await page.clock.fastForward(16000);
          }
          expected.push("close");
          if (attempt === 3) expected.push("fallback");
          await advanceUntil(expected);
          if (mode === "recover") {
            const recovered = [...expected, "open", "connect"];
            await advanceUntil(recovered);
            await page.clock.fastForward(20000);
            assert.deepEqual(await events(), recovered);
            assert.equal(await page.locator("canvas").evaluate(c => c.width), 1280);
            break;
          }
        }
        if (mode === "silent") assert.equal(await page.evaluate(() => window.__vnc.closed), 3);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
