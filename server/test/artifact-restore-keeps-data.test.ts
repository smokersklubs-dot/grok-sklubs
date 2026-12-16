import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-03 / acceptance steps 13-14 (fictitious data): restoring an older version of an app's CODE keeps the values the
 * app saved (personal and shared), and exporting the code carries the code only, never those values.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art-restore-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { pageVersions } = await import("../src/pagefiles.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { initComputer } = await import("../src/computer.js");
await initComputer();

async function call(cookie: string, url: string, method = "GET", data?: unknown) {
  const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: r.status, text: await r.text(), type: r.headers.get("content-type") ?? "" };
}
const json = (r: { status: number; text: string }) => { assert.equal(r.status, 200, r.text.slice(0, 200)); return JSON.parse(r.text); };

test("ART-03: restoring an older version of the code keeps saved values; the code export never carries them", async () => {
  const user = users.create("owner@example.test", "Owner", "unused-test-hash", "fr");
  const bot = bots.create(user.id, { name: "Devis" });
  const cookie = `${SESSION_COOKIE}=${createSession(user.id).token}`;
  const ctx = { user, bot };
  const v1 = publishPage({ name: "artifact-devis", title: "Devis (fictif)", html: "<h1>Devis v1</h1>", visibility: "private", files: [{ path: "calc.js", content: "export const marge=0.3" }] }, ctx, true);
  assert.ok(!v1.isError, v1.content);
  const page = pages.forPath(bot.id, "artifacts/artifact-devis.html", origin)!;
  const first = pageVersions.list(bot.id, page.path)[0].id;
  const root = `/pages/${page.token}`;

  const quotes = { quotes: [{ client: "Client Alpha (fictif)", total: 291 }, { client: "Client Bêta (fictif)", total: 850 }] };
  json(await call(cookie, `${root}/data/personal`, "PUT", { value: quotes, revision: 0 }));
  json(await call(cookie, `${root}/data/shared`, "PUT", { value: { tarifTransport: 35 }, revision: 0 }));

  const v2 = publishPage({ name: "artifact-devis", title: "Devis (fictif)", html: "<h1>Devis v2</h1>", visibility: "private", files: [{ path: "calc.js", content: "export const marge=0.25" }] }, ctx, true);
  assert.ok(!v2.isError, v2.content);
  const second = pageVersions.list(bot.id, page.path)[0].id;
  assert.notEqual(second, first, "a second version exists");

  const back = await call(cookie, `${root}/versions/${first}/restore`, "POST", { expectedVersionId: second });
  assert.equal(back.status, 200, back.text.slice(0, 200));
  const current = pages.byToken(page.token, origin) ?? pages.forPath(bot.id, page.path, origin)!;
  const token = current.token;
  const exported = await call(cookie, `/pages/${token}/export`);
  assert.equal(exported.status, 200);
  assert.match(exported.text, /Devis v1/, "the restored code is the first version");
  assert.match(exported.text, /marge=0\.3/);
  assert.doesNotMatch(exported.text, /Devis v2/);

  // The values saved before the restore are still there, unchanged.
  assert.deepEqual(json(await call(cookie, `/pages/${token}/data/personal`)).value, quotes);
  assert.deepEqual(json(await call(cookie, `/pages/${token}/data/shared`)).value, { tarifTransport: 35 });

  // The export of each version is code only: no saved value.
  for (const version of [first, second]) {
    const tar = await call(cookie, `/pages/${token}/export?version=${version}`);
    assert.equal(tar.status, 200);
    assert.match(tar.type, /x-tar/);
    for (const secretish of ["Client Alpha", "tarifTransport", "850"]) assert.ok(!tar.text.includes(secretish), `export v${version} has no saved value (${secretish})`);
  }
});
