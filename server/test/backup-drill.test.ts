import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";
import { assertDrillCleaned } from "./drill-cleanup.js";

// SK-P0-04 with the real Docker of this machine: deploy/backup.sh (online database copy, a computer's home, manifest,
// rotation; the whole archive encrypted with a passphrase) then deploy/restore-drill.sh (isolated project without network,
// /api/health, counts, one sealed value opened) and deploy/restore.sh (wrong passphrase, then the right one). Everything is made under test names and removed afterwards; the real
// install's volumes (sklubot_data, sklubot-home-*) are never touched.
// Needs Docker and a Sklubot server image (SKLUBOT_TEST_APP_IMAGE, else "sklubot-server"); skipped cleanly without them
// (CI builds both the bots' computer image and the server image).
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const docker = (...args: string[]) => spawnSync("docker", args, { encoding: "utf8", timeout: 120_000 });
const IMG = process.env.SKLUBOT_TEST_APP_IMAGE || "sklubot-server";
const hasDocker = docker("info").status === 0;
const hasImage = hasDocker && docker("image", "inspect", IMG).status === 0;
// An image built before backupcheck.js existed can't prove the key: build a current one (docker compose build) to run this.
const currentImage = hasImage && docker("run", "--rm", "--network", "none", "--entrypoint", "test", IMG, "-f", "/app/server/dist/backupcheck.js").status === 0;
const skip = !hasDocker ? "Docker is not available" : !hasImage ? `no Sklubot server image (${IMG})` : !currentImage ? `the ${IMG} image predates backupcheck.js: rebuild it` : false;

const id = `t${Date.now().toString(36)}${process.pid}`;
const VOL = `sklubot_test_data_${id}`;
const HOMEP = `sklubot-testhome-${id}-`;
const HOME = `${HOMEP}bot1`;
const APP = `sklubot-test-app-${id}`;
const SECRET = "drill-secret-drill-secret-drill-secret-0123";
const root = mkdtempSync(path.join(tmpdir(), "sklubot-drill-"));
const backups = path.join(root, "backups");
const pass = path.join(root, "pass.txt");
const wrong = path.join(root, "wrong.txt");
const clear = path.join(root, "sklubot-sauvegarde-20250301-030000.tar");
let latest = "";
const env = {
  ...process.env, SKLUBOT_BACKUP_DIR: backups, SKLUBOT_BACKUP_PASSPHRASE_FILE: pass, SKLUBOT_DATA_VOLUME: VOL,
  SKLUBOT_APP_IMAGE: IMG, SKLUBOT_HOME_PREFIX: HOMEP, SKLUBOT_ENV_FILE: path.join(root, "no.env"),
  SKLUBOT_BACKUP_KEEP_DAILY: "2", SKLUBOT_BACKUP_KEEP_WEEKLY: "1", SKLUBOT_BACKUP_REMOTE: "",
};
const run = (script: string, args: string[] = [], extra: Record<string, string> = {}) =>
  spawnSync("bash", [path.join(repo, "deploy", script), ...args], { encoding: "utf8", timeout: 600_000, env: { ...env, ...extra } });

after(() => {
  if (skip) return;
  docker("rm", "-f", APP);
  const aside = [VOL, HOME].flatMap((v) => docker("volume", "ls", "-q", "--filter", `name=^avant-restauration-.*-${v}$`).stdout.trim().split("\n").filter(Boolean));
  docker("volume", "rm", "-f", VOL, HOME, ...aside);
});

const SEED = `
const { q } = await import("/app/server/dist/db.js");
const { seal } = await import("/app/server/dist/auth.js");
const fs = await import("node:fs");
const t = Date.now();
q.run("INSERT INTO users (id, email, name, pass_hash, created_at) VALUES ('u1', 'a@example.com', 'A', 'scrypt$x$y', ?)", t);
q.run("INSERT INTO bots (id, user_id, name, shape, color, is_primary, created_at, updated_at) VALUES ('b1', 'u1', 'Juno', 'pebble', 'indigo', 1, ?, ?), ('b2', 'u1', 'Robin', 'pebble', 'teal', 0, ?, ?)", t, t, t, t);
for (let i = 1; i <= 5; i++) q.run("INSERT INTO rows (bot_id, generation, seq, rev, kind, body, created_at) VALUES ('b1', 1, ?, 1, 'message', '{}', ?)", i, t);
q.run("INSERT INTO vault (id, user_id, name, password_enc, created_at) VALUES ('v1', 'u1', 'Site', ?, ?)", seal("hunter2"), t);
fs.mkdirSync("/data/workspaces/b1", { recursive: true });
fs.writeFileSync("/data/workspaces/b1/rapport.txt", "contenu de la bibliothèque");
`;

test("backup then restore drill, with the real Docker", { skip: mustRun("docker", skip) }, () => {
  writeFileSync(pass, "une phrase de passe d'essai\n");
  assert.equal(docker("volume", "create", VOL).status, 0);
  const seeded = docker("run", "--rm", "-v", `${VOL}:/data`, "-e", "DATA_DIR=/data", "-e", `SESSION_SECRET=${SECRET}`, IMG, "node", "--no-warnings", "--input-type=module", "-e", SEED);
  assert.equal(seeded.status, 0, seeded.stderr);
  docker("volume", "create", HOME);
  docker("run", "--rm", "-v", `${HOME}:/h`, IMG, "sh", "-c", "mkdir -p /h/.config && echo connecté > /h/.config/login");
  // Stands for the running app (compose service "sklubot", as on the VPS and under Coolify): the copy is made online, and
  // the secrets come from its environment (Coolify keeps them there, not in a .env).
  docker("run", "--rm", "-v", `${VOL}:/data`, IMG, "sh", "-c", "echo verrou > /data/server.lock");
  const app = docker("run", "-d", "--name", APP, "--label", "com.docker.compose.service=sklubot", "--label", "com.docker.compose.project=sklubot-test",
    "-v", `${VOL}:/data`, "-e", `SESSION_SECRET=${SECRET}`, "-e", "DATA_DIR=/data", IMG, "sleep", "600");
  assert.equal(app.status, 0, app.stderr);

  // Older archives, for the rotation: kept = the 2 newest + the newest of 1 earlier week.
  mkdirSync(backups, { recursive: true });
  for (const f of ["sklubot-sauvegarde-20250101-030000.tar", "sklubot-sauvegarde-20250102-030000.tar", "sklubot-sauvegarde-20250110-030000.tar", "sklubot-sauvegarde-20250111-030000.tar"]) writeFileSync(path.join(backups, f), "");
  const b = run("backup.sh");
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.stdout, /1 compte\(s\), 2 bot\(s\), 5 ligne\(s\)/);
  assert.match(b.stdout, /Archive entière chiffrée avec la phrase de passe/);
  const archives = readdirSync(backups).filter((f) => f.startsWith("sklubot-sauvegarde-")).sort();
  assert.equal(archives.length, 3, archives.join(" "));
  assert.deepEqual(archives.slice(0, 2), ["sklubot-sauvegarde-20250110-030000.tar", "sklubot-sauvegarde-20250111-030000.tar"]);
  latest = path.join(backups, archives[2]);
  assert.match(latest, /\.tar\.enc$/);
  assert.notEqual(spawnSync("tar", ["tf", latest], { encoding: "utf8" }).status, 0, "nobody reads it without the passphrase");
  // Opened for the checks below. It is also exactly what this script wrote before: a clear .tar whose secrets only are encrypted.
  assert.equal(spawnSync("openssl", ["enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "600000", "-pass", `file:${pass}`, "-in", latest, "-out", clear]).status, 0);
  const list = spawnSync("tar", ["tf", clear], { encoding: "utf8" }).stdout;
  for (const f of ["./manifest.json", "./SHA256SUMS", "./db.sqlite", "./data.tar.gz", "./secrets.env.enc", `./homes/${HOME}.tar.gz`]) assert.ok(list.includes(f), `${f} in the archive`);
  assert.ok(!list.includes("secrets.env\n"), "no clear secrets in the archive");
  assert.ok(!existsSync(path.join(backups, "secrets")), "nothing clear beside it either");
  const manifest = JSON.parse(spawnSync("tar", ["xOf", clear, "./manifest.json"], { encoding: "utf8" }).stdout);
  assert.deepEqual([manifest.db.integrity, manifest.db.counts.users, manifest.db.counts.bots, manifest.db.counts.rows, manifest.secrets, manifest.homes, manifest.encrypted], ["ok", 1, 2, 5, "openssl", 1, "openssl"]);
  // The live database is not in the data archive: its consistent copy is db.sqlite. Nor is the running server's lock.
  const inner = spawnSync("sh", ["-c", `tar xOf "${clear}" ./data.tar.gz | tar tzf -`], { encoding: "utf8" }).stdout;
  assert.ok(inner.includes("./workspaces/b1/rapport.txt"));
  assert.ok(!/\.\/sklubot\.db(-wal|-shm)?\n/.test(inner));
  assert.ok(!/server\.lock/.test(inner), inner);
  // /api/health reads this.
  const status = JSON.parse(docker("run", "--rm", "-v", `${VOL}:/data`, IMG, "cat", "/data/backup-status.json").stdout);
  assert.equal(status.ok, true);
  assert.equal(status.secrets, "openssl");
  assert.equal(status.encrypted, "openssl");
  assert.equal(docker("inspect", "-f", "{{.State.Running}} {{.State.Paused}}", APP).stdout.trim(), "true false", "the app kept running");

  const d = run("restore-drill.sh");
  assert.equal(d.status, 0, d.stdout + d.stderr);
  assert.match(d.stdout, /RESTAURATION VÉRIFIÉE/);
  assert.match(d.stdout, /users : 1 \(identique/);
  assert.match(d.stdout, /rows : 5 \(identique/);
  assert.match(d.stdout, /valeur scellée s'ouvre avec le SESSION_SECRET de la sauvegarde \(vault\.password_enc\)/);
  assert.ok(readFileSync(path.join(backups, "restore-drill-dernier.txt"), "utf8").includes("RESTAURATION VÉRIFIÉE"));
  assertDrillCleaned(d.stdout, docker);

  // A wrong passphrase: the archive does not open, the drill says so and fails.
  writeFileSync(wrong, "pas la bonne\n");
  const w = run("restore-drill.sh", [latest], { SKLUBOT_BACKUP_PASSPHRASE_FILE: wrong });
  assert.equal(w.status, 1, w.stdout + w.stderr);
  assert.match(w.stdout, /l'archive chiffrée ne s'ouvre pas/);
  assertDrillCleaned(w.stdout, docker);
});

// An archive made before the whole of it was encrypted (clear .tar, encrypted secrets): still accepted. With a wrong
// passphrase its secrets stay closed: the drill says the key cannot be checked, and fails.
test("an older, clear archive still passes the drill", { skip: mustRun("docker", skip) }, () => {
  // Those archives also carried the lock of the server that was running (datalock.ts), written seconds before.
  const old = path.join(root, "old");
  mkdirSync(path.join(old, "data"), { recursive: true });
  const sh = spawnSync("bash", ["-euc", `cd "${old}"; mkdir x; tar xf "${clear}" -C x; tar xzf x/data.tar.gz -C data
    printf '{"pid":1,"host":"0a1b2c3d4e5f","startedAt":1,"heartbeatAt":%s000,"token":"abc","procStart":null}' "$(($(date +%s) + 40))" > data/server.lock
    # As the real archive is made, in a container as root: whoever runs this test must not become the owner of the restored files.
    tar czf x/data.tar.gz -C data --owner=0 --group=0 --numeric-owner .; cd x; find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS; tar cf "${clear}" --owner=0 --group=0 --numeric-owner .`], { encoding: "utf8" });
  assert.equal(sh.status, 0, sh.stderr);
  const o = run("restore-drill.sh", [clear]);
  assert.equal(o.status, 0, o.stdout + o.stderr);
  assert.match(o.stdout, /RESTAURATION VÉRIFIÉE/);
  assertDrillCleaned(o.stdout, docker);
  const ow = run("restore-drill.sh", [clear], { SKLUBOT_BACKUP_PASSPHRASE_FILE: wrong });
  assert.equal(ow.status, 1, ow.stdout + ow.stderr);
  assert.match(ow.stdout, /secrets de la sauvegarde non ouverts/);
  assert.match(ow.stdout, /NE s'ouvre PAS/);
  assertDrillCleaned(ow.stdout, docker);
});

test("the encrypted archive restores over an install in place; a wrong passphrase moves nothing", { skip: mustRun("docker", skip) }, () => {
  docker("rm", "-f", APP);
  const inData = (cmd: string) => docker("run", "--rm", "-v", `${VOL}:/data`, "-v", `${HOME}:/h`, IMG, "sh", "-c", cmd).stdout.trim();
  inData("echo changé > /data/workspaces/b1/rapport.txt; echo perdu > /h/.config/login; echo depuis > /data/depuis.txt");
  const asides = () => docker("volume", "ls", "-q", "--filter", `name=^avant-restauration-.*-${VOL}$`).stdout.trim();
  const rw = run("restore.sh", [latest], { SKLUBOT_BACKUP_PASSPHRASE_FILE: wrong, SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(rw.status, 0, rw.stdout + rw.stderr);
  assert.match(rw.stderr, /phrase de passe/);
  assert.match(rw.stderr, /Rien n'a été changé/);
  assert.equal(inData("cat /data/workspaces/b1/rapport.txt /h/.config/login /data/depuis.txt"), "changé\nperdu\ndepuis");
  assert.equal(asides(), "", "nothing was even set aside");
  const back = run("restore.sh", [latest], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(inData("cat /data/workspaces/b1/rapport.txt; echo; cat /h/.config/login; ls /data/depuis.txt 2>/dev/null"), "contenu de la bibliothèque\nconnecté");
  assert.ok(asides(), "the replaced data is kept aside");
  const old = run("restore.sh", [clear], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(old.status, 0, old.stdout + old.stderr);
  assert.equal(inData("cat /data/workspaces/b1/rapport.txt; ls /data/server.lock 2>/dev/null"), "contenu de la bibliothèque", "restored without the lock of the server of that time");
});
