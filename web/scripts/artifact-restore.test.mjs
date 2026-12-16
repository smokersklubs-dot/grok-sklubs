// A reload (or a phone putting the tab back after freeing its memory) must not close the page being edited.
// The open page is remembered for this tab only, never in the address.
//
//   node --experimental-strip-types --no-warnings --test scripts/artifact-restore.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
};
const { forgetArtifact, recalledArtifact, rememberArtifact } = await import("../src/lib/artifactRestore.ts");

const page = { token: "AbCdEfGhIjKlMnOp12345678", title: "Mon film", botId: "bot_1" };
beforeEach(() => store.clear());

test("an open page is remembered and given back as it was", () => {
  rememberArtifact(page);
  assert.deepEqual(recalledArtifact(), page);
});

test("closing the page forgets it, so a reload does not reopen what was closed", () => {
  rememberArtifact(page);
  rememberArtifact(null);
  assert.equal(recalledArtifact(), null);
  rememberArtifact(page);
  forgetArtifact();
  assert.equal(recalledArtifact(), null);
});

test("only pages are remembered: a web or desktop tab is a live session a reload does not bring back", () => {
  rememberArtifact({ ...page, kind: "web", url: "https://example.org" });
  assert.equal(recalledArtifact(), null);
  rememberArtifact({ ...page, kind: "desktop" });
  assert.equal(recalledArtifact(), null);
});

test("a token that is not one, or a damaged entry, is refused instead of being sent to the server", () => {
  rememberArtifact({ ...page, token: "../../etc/passwd" });
  assert.equal(recalledArtifact(), null);
  store.set("sklubot.openArtifact", "{not json");
  assert.equal(recalledArtifact(), null);
  store.set("sklubot.openArtifact", JSON.stringify({ token: "short", title: "x", botId: "b" }));
  assert.equal(recalledArtifact(), null);
});

test("storage refused (private mode): nothing is thrown, the page is just not remembered", () => {
  const real = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
  try {
    assert.doesNotThrow(() => rememberArtifact(page));
    assert.equal(recalledArtifact(), null);
    assert.doesNotThrow(() => forgetArtifact());
  } finally { globalThis.sessionStorage = real; }
});

test("the app restores it only into the conversation it belonged to, and keeps the token out of the address", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /recalledArtifact\(\)/);
  assert.match(app, /now\.view !== "chat" \|\| now\.selectedId !== project\.botId/, "never yanks the person out of another screen");
  assert.match(app, /useStore\.subscribe\(\(st, prev\) => \{ if \(st\.artifact !== prev\.artifact\) rememberArtifact\(st\.artifact\)/);
  const mod = readFileSync(new URL("../src/lib/artifactRestore.ts", import.meta.url), "utf8");
  assert.doesNotMatch(mod, /history\.(replace|push)State|\blocation\.(href|search)/, "the address stays clean");
});
