import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The backup made by hand (`backupcheck.js backup`, docs/release/EXPLOITATION.md §4) counts in /api/health, for what it is:
// « envoyée, non vérifiée » — the server wrote the whole archive out, it cannot know that it arrived. It hides nothing:
// a scheduled backup that fails stays a problem, and BACKUP_EXPECTED keeps its meaning.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-manual-health-"));
after(() => rmSync(root, { recursive: true, force: true }));
const DATA = path.join(root, "data"), OUT = path.join(root, "hors-serveur");
mkdirSync(OUT);
process.env.DATA_DIR = DATA;
process.env.SESSION_SECRET = "manual-health-manual-health-manual-0123";
process.env.NO_SCHEDULER = "1"; process.env.COMPUTER = "browser"; process.env.VOICE_LOCAL = "0"; process.env.MAIL_SMTP_PORT = "0";
process.env.BACKUP_EXPECTED = "1"; // as in production
process.env.DISK_FREE_MIN_MB = "0"; // the disk of the machine running the tests is not the subject
for (const k of ["DATA_KEYS", "DATA_KEY", "DB_PATH", "HOSTED_MODE", "SKLUBOT_BACKUP_AGE_RECIPIENT", "NODE_ENV"]) delete process.env[k];

const { q } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const { healthReport, resetHealthCache } = await import("../src/monitor.js");
const { generateIdentity } = await import("../src/agecrypt.js");
const { readArchive } = await import("../src/backuparchive.js");
const H = 3_600_000;
const MANUAL = path.join(DATA, "manual-backup-status.json"), SCRIPT = path.join(DATA, "backup-status.json");
const key = generateIdentity();
const backup = (...args: string[]) => spawnSync(process.execPath, ["--no-warnings", "--import", "tsx", "src/backupcheck.ts", "backup", "--recipient", key.recipient, ...args], { cwd: path.join(import.meta.dirname, ".."), env: process.env, encoding: "buffer", timeout: 60_000, maxBuffer: 64 << 20 });
const health = async () => { resetHealthCache(); const r = await healthReport(0); return { status: r.status, code: r.code, backup: r.checks.backup as { state: string; code: string; detail: any } }; };
const said = (h: Awaited<ReturnType<typeof health>>) => [h.status, h.code, h.backup.state, h.backup.code];
const at = (file: string, hoursAgo: number, more: object = {}) => writeFileSync(file, JSON.stringify({ at: Date.now() - hoursAgo * H, ok: true, ...more }));

users.create("p@exemple.test", "P", "scrypt$x$y", "fr");
q.run("UPDATE users SET created_at = ?", Date.now() - 30 * H);

test("a backup made by hand is counted, as sent and not verified; a failed one is not", async () => {
  assert.deepEqual(said(await health()), ["degraded", "no_backup", "degraded", "no_backup"]);
  const bad = backup("--out", path.join(root, "no-such-folder", "x.age"));
  assert.notEqual(bad.status, 0);
  assert.deepEqual(said(await health()), ["degraded", "no_backup", "degraded", "no_backup"], "no archive, no record");

  const ok = backup("--out", OUT);
  assert.equal(ok.status, 0, ok.stderr.toString());
  const h = await health();
  assert.deepEqual(said(h), ["ok", "ok", "ok", "sent_unverified"]);
  assert.deepEqual([h.backup.detail.source, h.backup.detail.verified, h.backup.detail.archive], ["manual", false, readdirSync(OUT)[0]], "the name, not the folder");
  assert.ok(h.backup.detail.ageHours < 1);
  assert.equal(existsSync(SCRIPT), false, "the scheduled backups' record is not touched");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM instance_backup")!.n, 0, "nothing is scheduled");

  // Straight to another machine (`ssh … > file`): no file name to tell; the record itself is never in an archive.
  const piped = backup();
  assert.equal(piped.status, 0, piped.stderr.toString());
  assert.equal(JSON.parse(readFileSync(MANUAL, "utf8")).archive, null);
  const archive = path.join(root, "piped.age"), dest = path.join(root, "restored");
  writeFileSync(archive, piped.stdout); mkdirSync(dest);
  assert.equal((await readArchive(createReadStream(archive), key.file, { dest, metaDir: path.join(root, "meta") })).ok, true);
  assert.equal(existsSync(path.join(dest, "manual-backup-status.json")), false);
});

test("it gets old like any other, only where backups are expected; it hides no failure of the scheduled ones", async () => {
  at(MANUAL, 30);
  assert.deepEqual(said(await health()), ["degraded", "backup_old", "degraded", "backup_old"]);
  process.env.BACKUP_EXPECTED = "0";
  assert.deepEqual(said(await health()), ["ok", "ok", "unknown", "backup_old"], "backups are made elsewhere: told, not counted");
  process.env.BACKUP_EXPECTED = "1";

  at(MANUAL, 1); at(SCRIPT, 40);
  assert.deepEqual(said(await health()), ["ok", "ok", "ok", "sent_unverified"], "the newest of the two");
  at(SCRIPT, 0.5);
  assert.deepEqual(said(await health()), ["ok", "ok", "ok", "ok"]);
  at(SCRIPT, 3, { ok: false });
  assert.deepEqual(said(await health()), ["degraded", "backup_failed", "degraded", "backup_failed"]);
  rmSync(SCRIPT); writeFileSync(MANUAL, "{ damaged");
  assert.deepEqual(said(await health()), ["degraded", "no_backup", "degraded", "no_backup"]);
});
