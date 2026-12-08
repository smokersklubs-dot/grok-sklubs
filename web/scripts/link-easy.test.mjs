// « Relier cet ordinateur » made impossible to get stuck on (RelayLink.tsx, lib/linkMode.ts): the page finds where it
// is (browser, older desktop app, new desktop app, linked) and shows ONE obvious next action; every failure keeps a
// way out. Pure rules first, then each state of the real page in the dev gallery (section=relais) in Chromium.
import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isSklubotElectronUa, linkMode, OPEN_APP_LINK, watchAppOpening } from "../src/lib/linkMode.ts";
import { onLinkHere, requestLinkHere, takeLinkHere } from "../src/lib/linkRequest.ts";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
// Electron's default user agent names the app (productName) and Electron: read from Electron 45.2.0 (app.userAgentFallback)
// with the 1.1.1 package.json; the 1.1.1 app sets no user agent of its own.
const OLD_APP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Sklubot/1.1.1 Chrome/156.0.8078.49 Electron/45.2.0 Safari/537.36";

test("where the page is: new app, older app, browser, phone", () => {
  const relay = { link: async () => ({ ok: false, reason: "later" }), status: async () => null };
  assert.equal(linkMode({ desktop: { isDesktop: true, relay }, userAgent: OLD_APP_UA, os: "windows" }), "app");
  // 1.0.x / 1.1.x: window.sklubotDesktop without `relay` (companion/src/preload/web-preload.js at desktop-v1.1.1).
  assert.equal(linkMode({ desktop: { isDesktop: true, platform: "win32", setBadge() {}, focus() {} }, userAgent: OLD_APP_UA, os: "windows" }), "old_app");
  // Even without the bridge, the Electron window of the app is not mistaken for a browser.
  assert.equal(linkMode({ desktop: undefined, userAgent: OLD_APP_UA, os: "windows" }), "old_app");
  assert.equal(linkMode({ desktop: { isDesktop: true, relay: { link: "no" } }, userAgent: CHROME_UA, os: "mac" }), "old_app");
  assert.equal(linkMode({ desktop: undefined, userAgent: CHROME_UA, os: "windows" }), "browser");
  assert.equal(linkMode({ desktop: undefined, userAgent: CHROME_UA, os: "linux" }), "browser");
  assert.equal(linkMode({ desktop: undefined, userAgent: "Mozilla/5.0 (Linux; Android 15) SklubotAndroid/2.0", os: "android" }), "phone");
  assert.equal(linkMode({ desktop: undefined, userAgent: "", os: null }), "phone");
  assert.equal(isSklubotElectronUa("Mozilla/5.0 Chrome/140 Electron/38.1.0 Safari/537.36"), false, "another Electron app is a browser");
  assert.equal(isSklubotElectronUa("Mozilla/5.0 sklubot-desktop/1.1.1 Chrome/140 Electron/38.1.0"), true);
});

test("the link that opens the app carries nothing", () => {
  assert.equal(OPEN_APP_LINK, "sklubot://relier");
  assert.doesNotMatch(OPEN_APP_LINK, /[?#&=]/);
});

/** A window and a document that only record listeners, and a clock the test moves. */
function fakeEnv() {
  const on = new Map();
  const target = { addEventListener: (k, f) => on.set(k, f), removeEventListener: (k) => on.delete(k) };
  const doc = { visibilityState: "visible", addEventListener: (k, f) => on.set(k, f), removeEventListener: (k) => on.delete(k) };
  let fire = null;
  const timers = { set: (f) => { fire = f; return 1; }, clear: () => { fire = null; } };
  return { on, target, doc, timers, tick: () => fire?.() };
}

test("after « Ouvrir l'appli Sklubot »: still focused means nothing opened", () => {
  const e = fakeEnv();
  const results = [];
  watchAppOpening(e.target, e.doc, (r) => results.push(r), 2500, e.timers);
  e.tick();
  assert.deepEqual(results, [false]);
  assert.equal(e.on.size, 0, "listeners removed");

  const b = fakeEnv();
  watchAppOpening(b.target, b.doc, (r) => results.push(r), 2500, b.timers);
  b.on.get("blur")();
  b.tick();
  assert.deepEqual(results, [false, true], "the browser handed over (blur)");

  const v = fakeEnv();
  watchAppOpening(v.target, v.doc, (r) => results.push(r), 2500, v.timers);
  v.doc.visibilityState = "hidden";
  v.on.get("visibilitychange")();
  v.tick();
  assert.deepEqual(results, [false, true, true], "the page was hidden");

  const s = fakeEnv();
  const stop = watchAppOpening(s.target, s.doc, (r) => results.push(r), 2500, s.timers);
  stop();
  s.tick();
  assert.equal(results.length, 3, "stopped: no answer");
});

test("a request from the app's menu is taken once, by whoever listens", () => {
  let heard = 0;
  const off = onLinkHere(() => { heard++; });
  assert.equal(takeLinkHere(), false);
  requestLinkHere();
  assert.equal(heard, 1);
  assert.equal(takeLinkHere(), true);
  assert.equal(takeLinkHere(), false);
  off();
  requestLinkHere();
  assert.equal(heard, 1);
  assert.equal(takeLinkHere(), true);
});

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("each state of « Relier cet ordinateur » shows one obvious action", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 400_000 }, async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch();
  const base = `${server.resolvedUrls.local[0]}?dev=gallery&embed=1&section=relais&theme=light`;
  const open = async (query, width = 1280) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR" });
    await page.goto(`${base}&${query}`, { waitUntil: "networkidle" });
    // The first page compiles the gallery (Vite, on demand): slow on a busy machine.
    await page.locator("#g-appareils .relay-pair").waitFor({ timeout: 90_000 });
    return { page, box: page.locator("#g-appareils .relay-pair") };
  };
  const primaries = (box) => box.locator(".btn-primary").count();
  try {
    // A browser on Windows: open the app first, download second; nothing opened → the download comes first.
    {
      const { page, box } = await open("os=windows");
      const openLink = box.getByRole("link", { name: "Ouvrir l’appli Sklubot" });
      assert.equal(await openLink.getAttribute("href"), "sklubot://relier");
      assert.equal(await box.getByRole("link", { name: "Je ne l’ai pas encore : Télécharger pour Windows" }).count(), 1);
      assert.equal(await primaries(box), 1, "one big button");
      assert.doesNotMatch(await box.locator(".relay-hero").innerText(), /Relais|jeton|protocole/i, "no jargon in the main text");
      await openLink.click();
      await box.locator(".relay-progress").waitFor();
      await box.locator(".relay-nothing").waitFor({ timeout: 8000 });
      assert.match(await box.locator(".relay-nothing").innerText(), /Rien ne s’est ouvert \? Télécharge l’appli\.[\s\S]*Télécharger pour Windows/);
      assert.equal(await primaries(box), 1, "still one big button: now the download");
      await page.close();
    }
    // Inside the old 1.1.1 app: « ancienne version », the update first, the code with its steps right there.
    {
      const { page, box } = await open("os=windows&desk=old");
      assert.match(await box.innerText(), /Ton appli Sklubot est une ancienne version\./);
      assert.doesNotMatch(await box.innerText(), /Ouvrir l’appli|Je ne l’ai pas encore/);
      assert.equal(await box.getByRole("link", { name: "Installer la nouvelle version" }).count(), 1);
      await box.getByRole("button", { name: "Relier quand même avec un code" }).click();
      const steps = await box.locator(".relay-code-steps").innerText();
      assert.match(steps, /clique « Sklubot », puis « Relais… »[\s\S]*Clique « Continuer »[\s\S]*Tape ce code ici/);
      assert.equal(await box.locator(".relay-code-steps input").count(), 1, "the code input is right there");
      await page.close();
    }
    // Inside the new app, not linked: « Relier cet ordinateur », then linked ✓ with its name.
    {
      const { page, box } = await open("os=windows&desk=unlinked");
      assert.equal(await primaries(box), 1);
      await box.getByRole("button", { name: "Relier cet ordinateur" }).click();
      await box.locator(".relay-done").waitFor();
      assert.match(await box.innerText(), /Cet ordinateur est relié ✓[\s\S]*« portable-lea »/);
      await page.close();
    }
    // A failure: what happened, « Réessayer », and the code.
    {
      const { page, box } = await open("os=windows&desk=unlinked&deskanswer=unreachable");
      await box.getByRole("button", { name: "Relier cet ordinateur" }).click();
      await box.locator(".relay-outcome").waitFor();
      assert.match(await box.locator(".relay-outcome").innerText(), /n’arrive pas à joindre Sklubot/);
      assert.equal(await box.getByRole("button", { name: "Réessayer" }).count(), 1);
      await box.getByRole("button", { name: "Relier avec un code" }).click();
      assert.equal(await box.getByRole("button", { name: "Afficher le code" }).count(), 1);
      assert.equal(await box.locator(".relay-code-steps input").count(), 1);
      await page.close();
    }
    // « Plus tard » earlier: the button is still there and asks again.
    {
      const { page, box } = await open("os=windows&desk=unlinked&deskanswer=later");
      await box.getByRole("button", { name: "Relier cet ordinateur" }).click();
      await box.locator(".relay-outcome").waitFor();
      assert.equal(await box.getByRole("button", { name: "Relier cet ordinateur" }).isEnabled(), true);
      await page.close();
    }
    // « Relier cet ordinateur… » clicked in the app's menu (or a sklubot://relier link): asked at once, no click here.
    {
      const { page, box } = await open("os=windows&desk=unlinked&deskrequest=1");
      await box.locator(".relay-done").waitFor();
      await page.close();
    }
    // Linked: « Cet ordinateur est relié ✓ » and its name, nothing to press.
    {
      const { page, box } = await open("os=windows&desk=linked", 390);
      assert.match(await box.innerText(), /Cet ordinateur est relié ✓[\s\S]*portable-lea/);
      assert.equal(await primaries(box), 0);
      await page.close();
    }
  } finally { await browser.close(); await server.close(); }
});
