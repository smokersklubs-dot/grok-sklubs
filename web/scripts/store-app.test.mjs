import assert from "node:assert/strict";
import { test } from "node:test";
import { resetStoreApp, storeApp } from "../src/lib/storeApp.ts";

// Opened from an App Store / Google Play build (mobile/src/lib/storeRules.ts adds ?app=store): no prices, no checkout
// (Apple 3.1.1, Google Play Payments), for the life of the tab. docs/STORES.md « Achats ».
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)) }; };

test("?app=store turns the store mode on and keeps it for the tab", () => {
  const tab = memory();
  resetStoreApp();
  assert.equal(storeApp("?app=store", tab), true);
  resetStoreApp();
  assert.equal(storeApp("?view=settings", tab), true, "moving to another page keeps it");
});

test("a plain visit shows everything; a broken storage never hides prices by mistake", () => {
  resetStoreApp();
  assert.equal(storeApp("", memory()), false);
  resetStoreApp();
  assert.equal(storeApp("?app=web", memory()), false);
  resetStoreApp();
  assert.equal(storeApp("", { getItem: () => { throw new Error("blocked"); }, setItem: () => {} }), false);
  resetStoreApp();
});
