import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-10: the Atelier's « Sauvegarder les données » / « Restaurer des données » (web/src/lib/appBackup.ts), run
 * against the real routes and SQLite with fictitious quote data. A backup holds both scopes (single value and
 * records); restoring after a loss brings everything back, restoring over existing data replaces nothing, a
 * damaged file is refused before any request, and another account can neither back up nor restore the app.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-backup-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { initComputer } = await import("../src/computer.js");
const backup = await import("../../web/src/lib/appBackup.ts");
await initComputer();

function account(name: string) {
  const user = users.create(name + "@example.test", name, "unused-test-hash", "fr");
  const bot = bots.create(user.id, { name: "Devis" });
  return { user, bot, cookie: `${SESSION_COOKIE}=${createSession(user.id).token}` };
}
/** The same contract as web/src/api.ts `api`: JSON in and out, an error for any non-2xx answer. */
function requester(cookie: string) {
  return async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(String((data as any)?.error ?? r.status)), { status: r.status });
    return data as T;
  };
}

test("ART-10: back up a quote app's data, lose it, restore it; a restore never overwrites", async () => {
  const owner = account("Alice"), stranger = account("Eve");
  const published = publishPage({ name: "artifact-devis", title: "Devis (fictif)", html: "<h1>Devis</h1>", visibility: "private" }, owner, true);
  assert.ok(!published.isError, published.content);
  const page = pages.forPath(owner.bot.id, "artifacts/artifact-devis.html", origin)!;
  const call = requester(owner.cookie), P = `/pages/${page.token}`;

  await call("PUT", `${P}/data/personal`, { value: { tva: 20, devise: "EUR" }, revision: 0 });
  await call("PUT", `${P}/data/shared`, { value: { marge: 0.3 }, revision: 0 });
  await call("POST", `${P}/records/personal/clients`, { id: "alpha", value: { name: "Client Alpha (fictif)" } });
  for (let i = 1; i <= 3; i++) await call("POST", `${P}/records/personal/quotes`, { id: `q${i}`, value: { client: "alpha", total: 100 * i } });
  await call("POST", `${P}/records/shared/tarifs`, { id: "boite", value: { prix: 1.25 } });

  const saved = await backup.backupApp(call, page.token);
  assert.equal(saved.format, backup.BACKUP_FORMAT);
  assert.deepEqual(saved.values, { personal: { tva: 20, devise: "EUR" }, shared: { marge: 0.3 } });
  assert.deepEqual(Object.keys(saved.records.personal).sort(), ["clients", "quotes"]);
  assert.deepEqual(saved.records.personal.quotes.map(r => r.id), ["q1", "q2", "q3"]);
  assert.deepEqual(saved.records.shared.tarifs.map(r => r.value), [{ prix: 1.25 }]);
  const file = JSON.stringify(saved, null, 2);
  assert.deepEqual(backup.parseBackup(file), saved, "the downloaded file reads back as the same backup");
  assert.match(backup.backupFileName("Devis (fictif) / été", new Date("2026-12-16T10:00:00Z")), /^Devis-fictif-ete-donnees-2026-12-16\.json$/);

  // Another account cannot read the app's data to back it up, nor restore into it.
  await assert.rejects(backup.backupApp(requester(stranger.cookie), page.token), (e: any) => e.status === 404);
  await assert.rejects(backup.restoreApp(requester(stranger.cookie), page.token, saved), (e: any) => e.status === 404);

  // A loss: one quote changed, two deleted, the values cleared.
  await call("PUT", `${P}/records/personal/quotes/q1`, { value: { client: "alpha", total: 999 }, revision: 1 });
  await call("DELETE", `${P}/records/personal/quotes/q2?revision=1`);
  await call("DELETE", `${P}/records/shared/tarifs/boite?revision=1`);
  q.run("DELETE FROM artifact_values WHERE page=? AND scope='personal'", page.token);

  const restored = await backup.restoreApp(call, page.token, backup.parseBackup(file)!);
  assert.deepEqual(restored, { added: 2, skipped: 3, values: 1, valuesKept: 1 });
  const quotes = await call<{ records: { id: string; value: any }[] }>("GET", `${P}/records/personal/quotes`);
  assert.deepEqual(quotes.records.map(r => [r.id, r.value.total]).sort(), [["q1", 999], ["q2", 200], ["q3", 300]], "q2 is back; q1 keeps its newer total");
  assert.deepEqual((await call<any>("GET", `${P}/records/shared/tarifs/boite`)).value, { prix: 1.25 });
  assert.deepEqual((await call<any>("GET", `${P}/data/personal`)).value, { tva: 20, devise: "EUR" });

  // Restoring the same file again adds nothing.
  assert.deepEqual(await backup.restoreApp(call, page.token, saved), { added: 0, skipped: 5, values: 0, valuesKept: 2 });

  // Not a backup: refused before any request.
  for (const bad of ["{oops", "[]", JSON.stringify({ ...saved, format: "other" }), JSON.stringify({ ...saved, records: { personal: { quotes: {} } } })])
    assert.equal(backup.parseBackup(bad), null, bad.slice(0, 40));
});
