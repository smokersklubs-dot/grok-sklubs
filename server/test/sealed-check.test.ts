import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A server started with another SESSION_SECRET (or DATA_KEYS) than the one its data was sealed with — the usual slip after
// a restore — starts, but says it loudly in its log and in /api/health: the vault and the connections would otherwise just
// read as empty. An install whose secrets open says nothing. No secret, sealed or not, is ever written in the log.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-sealed-"));
after(() => rmSync(root, { recursive: true, force: true }));
const server = path.join(import.meta.dirname, "..");
const GOOD = "bon-secret-bon-secret-bon-secret-0123", BAD = "autre-secret-autre-secret-autre-9876";
const VAULT = "valeur-du-coffre-fictive";
process.env.DATA_DIR = path.join(root, "unit");
process.env.SESSION_SECRET = GOOD;
for (const k of ["DATA_KEYS", "DATA_KEY", "DB_PATH", "HOSTED_MODE"]) delete process.env[k];

const env = (dir: string, secret: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({ ...process.env, DATA_DIR: dir, SESSION_SECRET: secret, NO_SCHEDULER: "1", COMPUTER: "browser", VOICE_LOCAL: "0", MAIL_SMTP_PORT: "0", BACKUP_EXPECTED: "0", DISK_FREE_MIN_MB: "0", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", ...extra });
const seed = (dir: string) => {
  const code = `const { q } = await import("./src/db.js"); const { seal } = await import("./src/auth.js"); const { users, vault } = await import("./src/store.js");
    const u = users.create("p@exemple.test", "P", "scrypt$x$y", "fr"); vault.create(u.id, { name: "Site", site: "", username: "", passwordEnc: seal(${JSON.stringify(VAULT)}), note: "" });`;
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", "tsx", "--input-type=module", "-e", code], { cwd: server, env: env(dir, GOOD), encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
};
const freePort = () => new Promise<number>((resolve) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });

/** Starts the real server, reads its health, stops it. */
async function start(dir: string, secret: string) {
  const port = await freePort();
  const child = spawn(process.execPath, ["--no-warnings", "--import", "tsx", "src/index.ts"], { cwd: server, env: env(dir, secret, { PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}` }), stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  const gone = new Promise((r) => child.once("exit", r));
  try {
    for (let i = 0; i < 240; i++) {
      if (child.exitCode !== null) break;
      const r = await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => null);
      if (r) return { status: r.status, health: await r.json() as any, out: () => out };
      await new Promise((r2) => setTimeout(r2, 250));
    }
    throw new Error(`the server did not start:\n${out}`);
  } finally { child.kill("SIGTERM"); await gone; }
}

test("the right secret: nothing is said; another one: the server starts and says it, without any secret", async () => {
  const dir = path.join(root, "install");
  seed(dir);
  const ok = await start(dir, GOOD);
  assert.deepEqual([ok.status, ok.health.status, ok.health.code], [200, "ok", "ok"], ok.out());
  assert.doesNotMatch(ok.out(), /\[data-key\]/);

  const bad = await start(dir, BAD);
  assert.deepEqual([bad.status, bad.health.ok, bad.health.status, bad.health.code], [200, true, "degraded", "secrets_unreadable"], "it runs, and the monitoring sees it");
  assert.match(bad.out(), /ATTENTION/);
  assert.match(bad.out(), /SESSION_SECRET/);
  assert.match(bad.out(), /vault\.password_enc/, "where, by name");
  for (const s of [GOOD, BAD, VAULT, "v2:s0:"]) assert.ok(!bad.out().includes(s), "no secret, no sealed value");
});

test("sealedCheck: a key that opens nothing is a problem; a few old leftovers are only counted; nothing sealed is fine", async () => {
  const { q, db } = await import("../src/db.js");
  const { users, vault } = await import("../src/store.js");
  const { parseKeyring, sealWith } = await import("../src/datakey.js");
  const { sealedCheck } = await import("../src/sealedcheck.js");
  const k1 = randomBytes(32).toString("hex"), k2 = randomBytes(32).toString("hex");
  const ring = parseKeyring({}, GOOD), other = parseKeyring({}, BAD);
  assert.deepEqual([sealedCheck(db, ring).checked, sealedCheck(db, ring).problems], [0, []], "a new install has nothing to open");

  const u = users.create("u@exemple.test", "U", "scrypt$x$y", "fr");
  const add = (name: string, passwordEnc: string) => vault.create(u.id, { name, site: "", username: "", passwordEnc, note: "" });
  for (let i = 0; i < 4; i++) add(`s${i}`, sealWith(ring.current, "x"));
  add("damaged", "not-sealed-at-all"); // a damaged value says nothing about the key
  assert.deepEqual(sealedCheck(db, ring).problems, []);
  const wrong = sealedCheck(db, other);
  assert.deepEqual(wrong.problems.map((p) => [p.key, p.reason, p.opened]), [["s0", "wrong-key", 0]]);
  assert.deepEqual(wrong.problems[0].where, ["vault.password_enc"]);

  // One value left from a secret changed long ago, among others that open: counted, no alarm.
  add("old", sealWith(other.current, "x"));
  const left = sealedCheck(db, ring);
  assert.deepEqual([left.problems, left.unreadable], [[], 1]);

  // A dedicated key taken out of DATA_KEYS, while SESSION_SECRET is right: named, whatever still opens elsewhere.
  const ringK1 = parseKeyring({ DATA_KEYS: `k1:${k1}` }, GOOD);
  q.run("UPDATE settings SET voice = ? WHERE user_id = ?", JSON.stringify({ ttsKeyEnc: sealWith(ringK1.current, "x") }), u.id);
  if (!q.get("SELECT 1 AS n FROM settings WHERE user_id = ?", u.id)) q.run("INSERT INTO settings (user_id, voice) VALUES (?, ?)", u.id, JSON.stringify({ ttsKeyEnc: sealWith(ringK1.current, "x") }));
  assert.deepEqual(sealedCheck(db, ringK1).problems, []);
  assert.deepEqual(sealedCheck(db, ring).problems.map((p) => [p.key, p.reason]), [["k1", "unknown-key"]]);
  assert.deepEqual(sealedCheck(db, parseKeyring({ DATA_KEYS: `k1:${k2}` }, GOOD)).problems.map((p) => [p.key, p.reason]), [["k1", "wrong-key"]]);
});
