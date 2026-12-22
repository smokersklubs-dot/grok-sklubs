// The service worker (public/sw.js) run for real against a pretend network and cache: without a network, the installed
// app opens on the app, not on another page of the site visited before.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://bots.example.test";
const PAGES = { "/": "app", "/telecharger": "app", "/confidentialite": "privacy policy", "/cgu": "terms" };

/** A browser with this worker installed. `caches` can already hold what an older version left. */
function browser(old = {}) {
  const caches = new Map(Object.entries(old).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
  const handlers = {};
  const net = { online: true };
  const key = (r) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
  const page = (body) => ({ ok: true, type: "basic", body, clone: () => page(body) });
  const fetch = async (r) => { if (!net.online) throw new TypeError("offline"); return page(PAGES[key(r)] ?? `file ${key(r)}`); };
  const open = async (name) => {
    if (!caches.has(name)) caches.set(name, new Map());
    const c = caches.get(name);
    return { put: async (r, v) => { c.set(key(r), v); }, addAll: async (list) => { for (const r of list) c.set(key(r), await fetch(r)); } };
  };
  const match = async (r) => { for (const c of caches.values()) if (c.has(key(r))) return c.get(key(r)); return undefined; };
  const self = { location: { origin: ORIGIN }, addEventListener: (type, fn) => { handlers[type] = fn; }, skipWaiting: async () => undefined, clients: { claim: async () => undefined } };
  vm.runInNewContext(SOURCE, { self, caches: { open, match, keys: async () => [...caches.keys()], delete: async (k) => caches.delete(k) }, fetch, URL, Response: { error: () => ({ body: "error" }) }, Promise });
  const run = async (type) => { let work; handlers[type]({ waitUntil: (p) => { work = p; } }); await work; };
  return {
    net, caches,
    install: async () => { await run("install"); await run("activate"); },
    visit: async (path) => {
      let answer;
      handlers.fetch({ request: { method: "GET", mode: "navigate", url: ORIGIN + path }, respondWith: (p) => { answer = p; } });
      const r = await answer;
      await new Promise((done) => setImmediate(done)); // the copy kept in the background
      return r.body;
    },
  };
}

test("offline, the app opens on the app after a visit to the privacy policy or the terms", async () => {
  const b = browser();
  await b.install();
  for (const path of ["/confidentialite", "/cgu"]) {
    assert.equal(await b.visit(path), PAGES[path]);
    b.net.online = false;
    assert.equal(await b.visit("/"), "app", `after ${path}`);
    b.net.online = true;
  }
});

test("offline, a visit to the app still refreshes the copy it opens on", async () => {
  const b = browser();
  await b.install();
  for (const c of b.caches.values()) c.clear();
  assert.equal(await b.visit("/?bot=b1"), "app");
  b.net.online = false;
  assert.equal(await b.visit("/"), "app");
});

test("a copy already wrong under an earlier version is dropped by the new one", async () => {
  const wrong = { body: "privacy policy", clone: () => wrong };
  const b = browser({ "sklubot-shell-v3": { "/": wrong } });
  await b.install();
  b.net.online = false;
  assert.equal(await b.visit("/"), "app");
});
