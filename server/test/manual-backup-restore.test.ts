import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, test } from "node:test";

// Manual backup and restore, proven offline without Docker (docs/release/EXPLOITATION.md, "Sauvegarde manuelle"):
//   1. an instance in a temporary DATA_DIR, with FICTITIOUS data: two accounts (one signs in with a password), bots, a
//      workflow, a vault value and a portable archive sealed with a dedicated data key (DATA_KEYS), a library file;
//   2. `backupcheck backup` (one run by hand: no S3, no schedule, the automatic backup stays off) → one encrypted file;
//   3. the data folder is destroyed;
//   4. `backupcheck extract` into a NEW empty folder; the server is started there with the SESSION_SECRET and DATA_KEYS
//      read back from the archive (not from this test), and everything is checked through the app's own code.
// The time from the start of the restore to "everything checked" is measured and printed.
// Every process gets its own environment: the keys are generated here, fictitious, and never printed.
const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f: string) => pathToFileURL(path.join(server, "src", f)).href;
const root = mkdtempSync(path.join(tmpdir(), "sklubot-manual-backup-"));
after(() => rmSync(root, { recursive: true, force: true }));
// This process loads only agecrypt.ts (no database); the rule for every test file still applies (test-data-guard).
process.env.DATA_DIR = path.join(root, "runner");

const DATA_A = path.join(root, "instance");
const DATA_B = path.join(root, "restored");
const OUT = path.join(root, "hors-serveur");
const META = path.join(root, "meta");
const SECRET = `fictif-${randomBytes(24).toString("hex")}`;
const DATA_KEYS = `k1:${randomBytes(32).toString("hex")}`;
const PASSWORD = "mot-de-passe-fictif-1";
const VAULT_VALUE = "valeur-coffre-fictive-123";

function baseEnv(dataDir: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir, NO_SCHEDULER: "1", COMPUTER: "browser", PUBLIC_URL: "https://sklubot.example", ...extra };
  for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DB_PATH", "DATA_KEY", "DATA_KEYS", "SESSION_SECRET", "SKLUBOT_BACKUP_AGE_RECIPIENT"]) if (!(k in extra)) delete env[k];
  return env;
}
function node(args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, ["--no-warnings", "--import", "tsx", ...args], { cwd: server, env, encoding: "buffer", timeout: 120_000, maxBuffer: 64 << 20 });
}
function script(code: string, env: NodeJS.ProcessEnv): any {
  const r = node(["--input-type=module", "-e", code], env);
  assert.equal(r.status, 0, r.stderr.toString());
  const lines = r.stdout.toString().trim().split("\n");
  return JSON.parse(lines[lines.length - 1]);
}
const cli = (args: string[], env: NodeJS.ProcessEnv) => node([path.join(server, "src", "backupcheck.ts"), ...args], env);

// What the app sees, through its own code: the same in the original and in the restored instance.
const SNAPSHOT = `
const { api } = await import(${JSON.stringify(src("routes.ts"))});
const { q, db } = await import(${JSON.stringify(src("db.ts"))});
const { unseal } = await import(${JSON.stringify(src("auth.ts"))});
const { createWorkflowDraftStore } = await import(${JSON.stringify(src("workflow-draft-store.ts"))});
const { config } = await import(${JSON.stringify(src("config.ts"))});
const fs = await import("node:fs"); const path = await import("node:path"); const { createHash } = await import("node:crypto");
const h = (s) => createHash("sha256").update(s).digest("hex");
const login = await api.request("/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: "https://sklubot.example", host: "sklubot.example" }, body: JSON.stringify({ email: "proprietaire@exemple.test", password: ${JSON.stringify(PASSWORD)} }) });
const owner = q.get("SELECT id FROM users WHERE email = 'proprietaire@exemple.test'");
const wf = createWorkflowDraftStore(db).get(owner.id, "wf_fictif");
const vault = q.get("SELECT password_enc FROM vault WHERE name = 'Site fictif'");
const arch = q.get("SELECT summary_enc, payload_enc FROM portable_archives WHERE id = 'pa_fictif'");
const bots = q.all("SELECT id, user_id, name FROM bots ORDER BY id");
const file = path.join(config.workspaceDir, bots.find((b) => b.name === "Juno fictif").id, "rapport.txt");
console.log(JSON.stringify({
  login: login.status,
  users: q.all("SELECT id, email, name FROM users ORDER BY id"),
  bots,
  workflow: wf ? { revision: wf.revision, draft: wf.draft } : null,
  vaultKey: vault.password_enc.split(":").slice(0, 2).join(":"),
  vault: unseal(vault.password_enc) === null ? null : h(unseal(vault.password_enc)),
  archive: [unseal(arch.summary_enc), unseal(arch.payload_enc)].map((v) => v === null ? null : h(v)),
  file: fs.existsSync(file) ? h(fs.readFileSync(file)) : null,
  integrity: q.get("PRAGMA integrity_check").integrity_check,
  autoBackup: q.get("SELECT COUNT(*) AS n FROM instance_backup").n,
}));`;

const SEED = `
const { api } = await import(${JSON.stringify(src("routes.ts"))});
const { q, db } = await import(${JSON.stringify(src("db.ts"))});
const { users, bots, vault } = await import(${JSON.stringify(src("store.ts"))});
const { hashPassword, seal } = await import(${JSON.stringify(src("auth.ts"))});
const { createWorkflowDraftStore } = await import(${JSON.stringify(src("workflow-draft-store.ts"))});
const { config } = await import(${JSON.stringify(src("config.ts"))});
const fs = await import("node:fs"); const path = await import("node:path");
const r = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", origin: "https://sklubot.example", host: "sklubot.example" }, body: JSON.stringify({ email: "proprietaire@exemple.test", password: ${JSON.stringify(PASSWORD)}, name: "Propriétaire fictif", locale: "fr", acceptTerms: true }) });
if (r.status !== 200) throw new Error("signup " + r.status + " " + await r.text());
const owner = users.byEmail("proprietaire@exemple.test");
users.create("invite@exemple.test", "Invité fictif", hashPassword("autre-mot-de-passe-1"), "fr");
const juno = bots.create(owner.id, { name: "Juno fictif" });
bots.create(owner.id, { name: "Robin fictif" });
createWorkflowDraftStore(db).create(owner.id, { id: "wf_fictif", ownerId: owner.id, version: 1, status: "draft",
  nodes: [{ id: "start", kind: "trigger", label: "Chaque matin" }, { id: "ok", kind: "approval", label: "Valider" }],
  edges: [{ id: "e1", source: "start", target: "ok" }] });
vault.create(owner.id, { name: "Site fictif", site: "https://exemple.test", username: "demo", passwordEnc: seal(${JSON.stringify(VAULT_VALUE)}), note: "" });
q.run("INSERT INTO portable_archives (id, user_id, bot_id, content_digest, summary_enc, payload_enc, byte_size, created_at) VALUES ('pa_fictif', ?, ?, 'd1', ?, ?, 10, ?)", owner.id, juno.id, seal("résumé fictif"), seal("contenu fictif"), Date.now());
fs.mkdirSync(path.join(config.workspaceDir, juno.id), { recursive: true });
fs.writeFileSync(path.join(config.workspaceDir, juno.id, "rapport.txt"), "rapport fictif de la bibliothèque\\n");
console.log(JSON.stringify({ ok: true }));`;

function readEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].startsWith('"') ? JSON.parse(m[2]) : m[2];
  }
  return out;
}

test("manual backup → destroy → restore into an empty folder: accounts, bots, workflow and sealed secrets come back", async () => {
  const { generateIdentity } = await import("../src/agecrypt.js");
  const key = generateIdentity();
  const keyFile = path.join(root, "cle-privee.txt");
  writeFileSync(keyFile, key.file, { mode: 0o600 });
  const envA = baseEnv(DATA_A, { SESSION_SECRET: SECRET, DATA_KEYS });

  // 1. The instance and its fictitious data.
  script(SEED, envA);
  const before = script(SNAPSHOT, envA);
  assert.equal(before.login, 200);
  assert.equal(before.users.length, 2);
  assert.equal(before.bots.filter((b: any) => /fictif/.test(b.name)).length, 2);
  assert.equal(before.vaultKey, "v2:k1", "the vault value is sealed with the dedicated data key, not the one derived from SESSION_SECRET");
  assert.ok(before.vault && before.archive.every(Boolean) && before.file && before.workflow);
  assert.equal(before.autoBackup, 0, "the automatic backup is not configured");

  // Safety: never written inside the data folder; never to a terminal (checked by the code, not here).
  const inside = cli(["backup", "--recipient", key.recipient, "--out", path.join(DATA_A, "x.age")], envA);
  assert.notEqual(inside.status, 0);
  assert.match(inside.stderr.toString(), /inside the data folder/);
  assert.equal(cli(["backup", "--recipient", "pas-une-cle", "--out", root], envA).status === 0, false);

  // 2. One manual backup, to a folder that stands for "off the server".
  mkdirSync(OUT);
  const t0 = Date.now();
  const b = cli(["backup", "--recipient", key.recipient, "--out", OUT], envA);
  const backupMs = Date.now() - t0;
  assert.equal(b.status, 0, b.stderr.toString());
  const report = JSON.parse(b.stderr.toString().trim().split("\n").pop()!);
  assert.equal(report.ok, true);
  assert.equal(report.db.integrity, "ok");
  assert.equal(report.db.counts.users, 2);
  const archives = readdirSync(OUT);
  assert.equal(archives.length, 1);
  assert.match(archives[0], /^sklubot-auto-\d{8}-\d{6}\.tar\.gz\.age$/);
  const archive = path.join(OUT, archives[0]);
  const bytes = readFileSync(archive);
  for (const plain of [SECRET, DATA_KEYS.slice(3), VAULT_VALUE, "proprietaire@exemple.test"]) assert.equal(bytes.includes(Buffer.from(plain)), false, "the archive is encrypted end to end");
  assert.equal(script("const { q } = await import(" + JSON.stringify(src("db.ts")) + "); console.log(JSON.stringify({ n: q.get('SELECT COUNT(*) AS n FROM instance_backup').n, runs: q.get('SELECT COUNT(*) AS n FROM backup_runs').n }));", envA).n, 0, "a manual backup does not turn the automatic backup on");
  assert.equal(existsSync(path.join(DATA_A, "backup-status.json")), false);
  // The same file through the standard checks (decrypts, every SHA-256 matches).
  const v = cli(["verify", "--identity", keyFile, archive], baseEnv(root));
  assert.equal(v.status, 0, v.stdout.toString() + v.stderr.toString());
  const verify = JSON.parse(v.stdout.toString());
  assert.equal(verify.sessionSecret, true);
  assert.equal(verify.dataKeys, true);

  // The same command writing to stdout (what `ssh … docker exec … > file` uses): a complete, valid archive too.
  const piped = cli(["backup", "--recipient", key.recipient], envA);
  assert.equal(piped.status, 0, piped.stderr.toString());
  const pipedFile = path.join(root, "par-ssh.tar.gz.age");
  writeFileSync(pipedFile, piped.stdout);
  assert.equal(cli(["verify", "--identity", keyFile, pipedFile], baseEnv(root)).status, 0);

  // Two manual backups at the same time (two windows): each has its own temporary folder, both archives are complete.
  const runAsync = (file: string) => new Promise<number>((resolve) => {
    const p = spawn(process.execPath, ["--no-warnings", "--import", "tsx", path.join(server, "src", "backupcheck.ts"), "backup", "--recipient", key.recipient, "--out", file], { cwd: server, env: envA, stdio: "ignore" });
    p.on("exit", (code) => resolve(code ?? 1));
  });
  const twin = [path.join(root, "a.tar.gz.age"), path.join(root, "b.tar.gz.age")];
  assert.deepEqual(await Promise.all(twin.map(runAsync)), [0, 0]);
  for (const f of twin) assert.equal(cli(["verify", "--identity", keyFile, f], baseEnv(root)).status, 0, `${f} verifies`);
  assert.deepEqual(readdirSync(DATA_A).filter((n) => n.startsWith(".backup-app-tmp")), [], "temporary folders removed");

  // 3. The server is lost.
  rmSync(DATA_A, { recursive: true, force: true });

  // 4. Restore into a new, empty folder; a non-empty one is refused.
  mkdirSync(DATA_B);
  writeFileSync(path.join(DATA_B, "deja-la.txt"), "x");
  const refused = cli(["extract", "--identity", keyFile, archive, DATA_B, "--meta", META], baseEnv(root));
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr.toString(), /not empty/);
  rmSync(path.join(DATA_B, "deja-la.txt"));

  const t1 = Date.now();
  const x = cli(["extract", "--identity", keyFile, archive, DATA_B, "--meta", META], baseEnv(root));
  assert.equal(x.status, 0, x.stdout.toString() + x.stderr.toString());
  const extractMs = Date.now() - t1;
  // The keys come from the archive: the same as before, never regenerated.
  const secrets = readEnvFile(path.join(META, "secrets.env"));
  assert.equal(secrets.SESSION_SECRET, SECRET);
  assert.equal(secrets.DATA_KEYS, DATA_KEYS);
  const after = script(SNAPSHOT, baseEnv(DATA_B, { SESSION_SECRET: secrets.SESSION_SECRET, DATA_KEYS: secrets.DATA_KEYS }));
  const restoreMs = Date.now() - t1;
  assert.deepEqual(after, before, "accounts, bots, workflow, sealed values, files: identical after the restore");

  // Without the right keys the sealed values do not open: why the keys must be kept, not regenerated.
  const wrong = script(SNAPSHOT, baseEnv(DATA_B, { SESSION_SECRET: secrets.SESSION_SECRET, DATA_KEYS: `k1:${randomBytes(32).toString("hex")}` }));
  assert.equal(wrong.vault, null);
  assert.deepEqual(wrong.archive, [null, null]);
  assert.equal(wrong.login, 200, "the accounts themselves do not depend on the data key");

  console.log(`manual backup: ${backupMs} ms (${bytes.length} bytes); restore: extract ${extractMs} ms, extract + server started + all checks ${restoreMs} ms (fictitious data, ${createHash("sha256").update(bytes).digest("hex").slice(0, 12)})`);
});
