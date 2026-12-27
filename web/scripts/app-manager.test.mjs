import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRows, appTab, appUrl, scopedAppState } from "../src/lib/appManager.ts";

const mine = "Mine_token_123456";
const guest = "Guest-token-654321";
const orphan = "Orphan_token_99999";

test("the manager lists created, shared and installed applications once each", () => {
  const rows = appRows(
    [
      { workshopToken: mine, botId: "b1", title: "Budget", updatedAt: 3 },
      { botId: "b1", title: "Un document, pas une application", updatedAt: 2 },
      { workshopToken: mine, botId: "b1", title: "Doublon", updatedAt: 1 },
    ],
    [
      { token: guest, title: "Planning partagé", role: "viewer", createdAt: 5 },
      { token: mine, title: "Même jeton", role: "editor", createdAt: 4 },
    ],
    [
      { id: guest, title: "Planning partagé", installedAt: 9 },
      { id: orphan, title: "Accès retiré", installedAt: 8 },
      { id: "x", title: "jeton invalide", installedAt: 7 },
    ],
  );
  assert.deepEqual(rows.map((r) => [r.token, r.source, r.installed]), [
    [mine, "created", false],
    [guest, "shared", true],
    [orphan, "installed", true],
  ]);
  assert.equal(rows[0].botId, "b1");
  assert.equal(rows[1].botId, undefined, "a shared creation never opens in the Atelier");
  assert.equal(rows[1].role, "viewer");
  assert.deepEqual(appTab(rows, "created").map((r) => r.token), [mine]);
  assert.deepEqual(appTab(rows, "shared").map((r) => r.token), [guest]);
  assert.deepEqual(appTab(rows, "installed").map((r) => r.token), [guest, orphan]);
});

test("outside the desktop app, nothing is marked installed", () => {
  const rows = appRows([{ workshopToken: mine, botId: "b1", title: "A", updatedAt: 1 }], [], null);
  assert.deepEqual(rows.map((r) => r.installed), [false]);
  assert.deepEqual(appTab(rows, "installed"), []);
});

test("the open link is the AppMode address and escapes the token", () => {
  assert.equal(appUrl(mine), "/?app=" + mine);
  assert.equal(appUrl("a&b"), "/?app=a%26b");
});

test("AppMode falls back to the invitation, as a guest, only after a refusal of the owner route", () => {
  const src = readFileSync(new URL("../src/components/AppMode.tsx", import.meta.url), "utf8");
  assert.match(src, /\/versions`/);
  assert.match(src, /\[403, 404\]\.includes\(e\.status\)/);
  assert.match(src, /\/collaboration`/);
  assert.match(src, /guestPreview\(info\.preview/);
  assert.match(src, /guest=\{true\}/);
  assert.match(src, /scopedAppState\(loaded, account, token\)/);
  const dialog = readFileSync(new URL("../src/components/ArtifactCollaboration.tsx", import.meta.url), "utf8");
  assert.match(dialog, /info && preview && <InstallAppButton/);
  const creations = readFileSync(new URL("../src/components/CreationsView.tsx", import.meta.url), "utf8");
  assert.match(creations, /<AppManager \/>/);
});



test("app mode never displays a previous account or token while the new authorization is pending", () => {
  const ready = { kind: "ready", account: "alice", token: mine, app: { title: "private", preview: "/signed" } };
  assert.equal(scopedAppState(ready, "alice", mine), ready);
  for (const [account, token] of [["bob", mine], ["alice", guest], [undefined, mine]]) {
    assert.deepEqual(scopedAppState(ready, account, token), { kind: "loading" });
  }
  assert.deepEqual(scopedAppState({ kind: "missing", account: "alice", token: mine }, "bob", mine), { kind: "loading" });
});
