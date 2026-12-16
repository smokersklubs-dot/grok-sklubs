import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("visual clips: preview and offline export agree, controls persist on phone and desktop", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000
}, async t => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 500 });
    await page.goto(server.resolvedUrls.local[0] + "?dev=gallery&embed=1&section=studio&tab=layers&lang=fr&t=11.5", { waitUntil: "domcontentloaded" });
    if (width > 500) {
      const detected = await page.evaluate(async () => {
        const { sampleBorder } = await import("/src/lib/studioBorder.ts");
        const plate = document.createElement("canvas");
        plate.width = plate.height = 64;
        const ctx = plate.getContext("2d");
        ctx.fillStyle = "#21cc13"; ctx.fillRect(0,0,64,64);
        ctx.fillStyle = "red"; ctx.fillRect(6,6,52,52);
        const color = sampleBorder(plate);
        ctx.fillRect(0,0,32,64);
        return [color, sampleBorder(plate)];
      });
      assert.deepEqual(detected, ["#21cc13", undefined]);
      const [preview, offline] = await page.evaluate(async src => {
        const canvas = document.createElement("canvas");
        canvas.width = 120; canvas.height = 80;
        const ctx = canvas.getContext("2d");
        async function plate(a, b) {
          ctx.fillStyle = a; ctx.fillRect(0, 0, 60, 80);
          ctx.fillStyle = b; ctx.fillRect(60, 0, 60, 80);
          const image = new Image(); image.src = canvas.toDataURL(); await image.decode(); return image;
        }
        const assets = new Map([["clip:base", await plate("blue", "blue")], ["clip:fg", await plate("lime", "red")]]);
        const base = { kind: "visual", id: "base", start: 0, inPoint: 0, outPoint: 2, scale: 1 };
        const chroma = { color: "#00ff00", tolerance: .22, softness: .15, spill: .5 };
        const story = { aspect: "wide", captions: [], scenes: [{ style: "type", text: "", media: "", seconds: 2 }] };
        function samples(renderer) {
          return [{}, { chroma }, { flipX: true, chroma }, { blend: "screen" }, { shape: "diamond" },
            { keys: [{ t: 0, rotation: 0 }, { t: 2, rotation: 360 }] },
            { shape: "ellipse", flipY: true, rotation: 45, chroma, zoom: [{ t: 0, x: .5, y: .5, scale: 1.2 }] },
            { chroma, effects: [{ id: "grain", amount: .5, seed: 1 }] }, { crop: { left: .5, top: 0, right: 0, bottom: 0 } }].map(patch => {
              renderer.drawFrame(canvas, { ...story, clips: [base, { ...base, id: "fg", ...patch }] }, assets, 1);
              return { frame: canvas.toDataURL(), center: [...ctx.getImageData(60,40,1,1).data].slice(0,3), points: [[20,40], [100,40], [4,4]].map(([x,y]) => [...ctx.getImageData(x,y,1,1).data].slice(0,3)) };
            });
        }
        return [samples(await import("/src/lib/studioStory.ts")), samples(await import(src))];
      }, "data:text/javascript;base64," + Buffer.from(studioCanvasSource()).toString("base64"));
      assert.deepEqual(preview, offline);
      const red = [255,0,0], blue = [0,0,255], green = [0,255,0];
      assert.deepEqual(preview[0].points, [green,red,green]);
      assert.deepEqual(preview[1].points, [blue,red,blue]);
      assert.deepEqual(preview[2].points, [red,blue,red]);
      assert.deepEqual(preview[3].points[1], [255,0,255]);
      assert.deepEqual(preview[4].points, [green,red,blue]);
      assert.deepEqual(preview[5].points, [red,green,red]);
      assert.deepEqual(preview[7].points[0], blue);
      assert.deepEqual(preview[8].center, red);
      assert.deepEqual(preview[8].points, [blue,blue,blue]);
      await page.locator(".studio-layer-list").getByText(/Logo/).click();
    } else {
      await page.locator(".studio-seg-body").filter({ hasText: "Logo" }).first().tap();
      await page.locator('[data-action="animation"]').tap();
    }
    const panel = page.locator(".studio-composite");
    await panel.getByText("Incrustation et fusion", { exact: true }).click();
    await panel.getByText("Recadrer", { exact: true }).click();
    await panel.getByRole("slider", { name: /Gauche/ }).press("ArrowRight");
    await panel.getByText("Recadrer", { exact: true }).click();
    await panel.getByLabel("Mode de fusion").selectOption("multiply");
    await panel.getByLabel("Masque").selectOption("rounded");
    await panel.getByLabel("Retirer une couleur").check();
    await panel.getByRole("button", { name: "Bleu" }).click();
    await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.clips.find(c => c.id === "logo").chroma?.color === "#0000ff");
    const clip = await page.evaluate(() => window.__studioSaves.at(-1).story.clips.find(c => c.id === "logo"));
    assert.equal(clip.blend, "multiply");
    assert.equal(clip.shape, "rounded");
    assert.equal(clip.crop.left, .01);
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await panel.getByRole("button", { name: "Réinitialiser la composition" }).click();
    await page.waitForFunction(() => !window.__studioSaves.at(-1).story.clips.find(c => c.id === "logo").chroma);
    assert.equal(await panel.getByLabel("Masque").inputValue(), "");
    if (process.env.SKLUBOT_SHOTS) {
      await panel.getByLabel("Retirer une couleur").check();
      await panel.getByRole("button", { name: "Vert" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.SKLUBOT_SHOTS + "/fusion-" + width + ".png" });
    }
    await page.goto(server.resolvedUrls.local[0] + "?dev=gallery&embed=1&section=studio&tab=layers&lang=fr&t=1", { waitUntil: "domcontentloaded" });
    if (width > 500) await page.locator(".studio-layer-list").getByText(/Vagues/).click();
    else {
      await page.locator(".studio-seg-body").filter({ hasText: "Vagues" }).first().tap();
      await page.locator('[data-action="volume"]').tap();
    }
    const audio = page.locator(".studio-levels");
    await audio.locator("summary").click();
    await audio.getByRole("button", { name: "Fondu d’entrée" }).click();
    await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.clips.find(c => c.id === "vagues").levels?.length === 2);
    const levels = await page.evaluate(() => window.__studioSaves.at(-1).story.clips.find(c => c.id === "vagues").levels);
    assert.deepEqual(levels, [{ t: 0, gain: 0 }, { t: 1, gain: 1 }]);
    assert.ok(await audio.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SKLUBOT_SHOTS) {
      await audio.locator("svg").scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.SKLUBOT_SHOTS + "/audio-" + width + ".png" });
    }
    await audio.getByRole("button", { name: "Effacer la courbe" }).click();
    await audio.getByRole("button", { name: "Fondu de sortie" }).waitFor();
    await page.close();
  }
});
