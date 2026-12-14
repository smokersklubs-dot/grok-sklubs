import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("video music: listen first, then apply to the existing editor on desktop and phone", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000
}, async t => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const width of [1440,390]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    const base=server.resolvedUrls.local[0];
    await page.goto(base+"?dev=gallery&embed=1&section=studio&lang=fr"+(width>500?"&tab=film":""));
    if(width<500) { await page.locator('[data-action="sound-group"]').first().click(); await page.locator('[data-action="music"]').first().click(); }
    await page.getByText(/Composer pour cette vidéo/).first().click();
    await page.getByLabel("Style et instruments").fill("Piano soul");
    await page.getByRole("button",{name:"Composer une instru"}).click();
    const audio=page.getByLabel("Composer pour cette vidéo",{exact:true});
    await audio.waitFor();
    await audio.evaluate(async el => { await el.play(); el.pause(); });
    assert.equal(await page.evaluate(()=>window.__studioSaves.length),0);
    assert.ok((await audio.boundingBox()).width<=width);
    await page.getByRole("button",{name:/Ajouter au montage|Remplacer la musique/}).click();
    await page.waitForFunction(()=>window.__studioSaves.at(-1)?.story.audio==="audio/score-test.wav");
    assert.ok(await page.evaluate(()=>window.__studioSaves.at(-1).story.ducking.tracks.includes("music")));
    await page.close();
  }
});
