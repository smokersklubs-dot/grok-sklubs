import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";

// deploy/backup.sh and deploy/restore.sh with a key: the WHOLE archive is encrypted (age, or openssl with a passphrase),
// not only its secrets; it restores with the right key and is refused with a wrong one before anything is replaced; a
// copy off the server is refused without encryption. Against a fake « docker » (no Docker needed: it writes down every
// call and stands for the volumes), with the real tar, openssl and age. The same with the real Docker: backup-drill.test.ts.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const root = mkdtempSync(path.join(tmpdir(), "sklubot-crypt-"));
after(() => rmSync(root, { recursive: true, force: true }));
const posix = process.platform === "win32" ? "Windows host: the scripts are POSIX" : false;
const noAge = spawnSync("age-keygen", ["-h"], { encoding: "utf8" }).error ? "age is not installed" : false;

const MARK = "client@exemple.invalid"; // stands for what the database and the bots' folders hold
const bin = path.join(root, "bin");
const log = path.join(root, "docker.log");
const sent = path.join(root, "sent.log");
const status = path.join(root, "backup-status.json");
const pass = path.join(root, "pass.txt");
const wrongPass = path.join(root, "wrong.txt");
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SKLUBOT_")));
let n = 0;

function setup() {
  if (existsSync(bin)) return;
  mkdirSync(bin, { recursive: true });
  // What a volume copy gives: the database copy and the data archive land in the folder mounted on /b.
  writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env bash
printf '%s' "docker $*" | tr '\\n' ' ' >> "${log}"; echo >> "${log}"
b=""; prev=""
for a in "$@"; do if [ "$prev" = -v ]; then case "$a" in *:/b|*:/b:ro) b="\${a%%:/b*}" ;; esac; fi; prev="$a"; done
case "$*" in
  *"VACUUM INTO"*) printf '{"integrity":"ok","userVersion":2,"counts":{"users":1,"bots":2,"rows":3}}' ;;
  *"tar czf /b/data.tar.gz"*) mkdir -p "$b/tmpd" && echo "${MARK}" > "$b/tmpd/conversation.txt" && tar czf "$b/data.tar.gz" -C "$b/tmpd" . && rm -rf "$b/tmpd" && echo "${MARK}" > "$b/db.sqlite" ;;
  *"cat > /data/backup-status.json"*) cat > "${status}" ;;
esac
exit 0
`);
  for (const t of ["rsync", "rclone"]) writeFileSync(path.join(bin, t), `#!/bin/sh\necho "${t} $*" >> "${sent}"\n`);
  for (const f of ["docker", "rsync", "rclone"]) chmodSync(path.join(bin, f), 0o755);
  writeFileSync(pass, "une phrase de passe d'essai\n");
  writeFileSync(wrongPass, "pas la bonne\n");
}
const run = (script: string, args: string[], extra: Record<string, string> = {}, input = "") => {
  setup();
  writeFileSync(log, ""); rmSync(sent, { force: true });
  const r = spawnSync("bash", [path.join(repo, "deploy", script), ...args], {
    encoding: "utf8", timeout: 60_000, input,
    env: { ...cleanEnv, PATH: `${bin}:${process.env.PATH}`, SKLUBOT_ENV_FILE: path.join(root, "no.env"), SKLUBOT_DATA_VOLUME: "essai_data", SKLUBOT_HOME_PREFIX: "essai-home-", ...extra },
  });
  return { ...r, out: r.stdout + r.stderr, calls: readFileSync(log, "utf8") };
};
const archivesIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("sklubot-sauvegarde-")).sort() : []);
const saved = () => JSON.parse(readFileSync(status, "utf8"));
/** Nothing of this install was replaced, emptied or even set aside. */
const untouched = (calls: string) => assert.ok(!/volume create|-delete|cp -a|rm -f|compose .* stop/.test(calls), `nothing was touched:\n${calls}`);

function backupWith(env: Record<string, string>, args: string[] = []) {
  const dir = path.join(root, `d${++n}`);
  const r = run("backup.sh", [dir, ...args], env);
  assert.equal(r.status, 0, r.out);
  const files = archivesIn(dir);
  assert.equal(files.length, 1, files.join(" "));
  return { r, dir, name: files[0], file: path.join(dir, files[0]) };
}

test("a passphrase: the whole archive is encrypted, restores with it, and a wrong one changes nothing", { skip: posix }, () => {
  const b = backupWith({ SKLUBOT_BACKUP_PASSPHRASE_FILE: pass });
  assert.match(b.name, /^sklubot-sauvegarde-\d{8}-\d{6}\.tar\.enc$/);
  const bytes = readFileSync(b.file);
  for (const plain of [MARK, "manifest.json", "db.sqlite", "SHA256SUMS"]) assert.ok(!bytes.includes(plain), `« ${plain} » cannot be read without the passphrase`);
  assert.notEqual(spawnSync("tar", ["tf", b.file], { encoding: "utf8" }).status, 0, "not a tar anyone can open");
  assert.ok(!existsSync(path.join(b.dir, "secrets")), "nothing clear beside it");
  assert.deepEqual(readdirSync(b.dir).filter((f) => !f.startsWith("sklubot-sauvegarde-")), [], "no working file left");
  assert.match(b.r.stdout, /Archive entière chiffrée/);
  assert.equal(saved().archive, b.name);
  assert.deepEqual([saved().ok, saved().encrypted], [true, "openssl"], "the monitoring reads that it is encrypted");

  const bad = run("restore.sh", [b.file], { SKLUBOT_BACKUP_PASSPHRASE_FILE: wrongPass, SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /phrase de passe/);
  assert.match(bad.stderr, /Rien n'a été changé/);
  untouched(bad.calls);
  const none = run("restore.sh", [b.file], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(none.status, 0);
  assert.match(none.stderr, /SKLUBOT_BACKUP_PASSPHRASE_FILE/);
  untouched(none.calls);
  const cut = path.join(root, "coupee.tar.enc");
  writeFileSync(cut, bytes.subarray(0, Math.floor(bytes.length / 2 / 16) * 16));
  const half = run("restore.sh", [cut], { SKLUBOT_BACKUP_PASSPHRASE_FILE: pass, SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(half.status, 0, "a truncated archive is refused");
  assert.match(half.stderr, /Rien n'a été changé/);
  untouched(half.calls);

  const good = run("restore.sh", [b.file], { SKLUBOT_BACKUP_PASSPHRASE_FILE: pass, SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(good.status, 0, good.out);
  assert.match(good.stdout, /Restauration terminée/);
  assert.match(good.calls, /essai_data:\/data .*tar xzf \/b\/data\.tar\.gz/);
});

test("an age key: the whole archive is encrypted for it, and only its private key restores it", { skip: posix || mustRun("tools", noAge) }, () => {
  const id = path.join(root, "cle.txt"), other = path.join(root, "autre.txt");
  for (const f of [id, other]) assert.equal(spawnSync("age-keygen", ["-o", f]).status, 0);
  const recipient = spawnSync("age-keygen", ["-y", id], { encoding: "utf8" }).stdout.trim();
  const b = backupWith({ SKLUBOT_BACKUP_AGE_RECIPIENT: recipient });
  assert.match(b.name, /^sklubot-sauvegarde-\d{8}-\d{6}\.tar\.age$/);
  const bytes = readFileSync(b.file);
  assert.ok(bytes.subarray(0, 21).equals(Buffer.from("age-encryption.org/v1")));
  for (const plain of [MARK, "manifest.json", "db.sqlite"]) assert.ok(!bytes.includes(plain), `« ${plain} » cannot be read without the key`);
  assert.equal(saved().encrypted, "age");

  const bad = run("restore.sh", [b.file], { SKLUBOT_BACKUP_AGE_IDENTITY: other, SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /clé/);
  assert.match(bad.stderr, /Rien n'a été changé/);
  untouched(bad.calls);
  const none = run("restore.sh", [b.file], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(none.status, 0);
  assert.match(none.stderr, /SKLUBOT_BACKUP_AGE_IDENTITY/);
  untouched(none.calls);
  const good = run("restore.sh", [b.file], { SKLUBOT_BACKUP_AGE_IDENTITY: id, SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(good.status, 0, good.out);
  assert.match(good.calls, /essai_data:\/data .*tar xzf \/b\/data\.tar\.gz/);
});

test("--copie-locale (deploy/auto-update.sh): a copy this server can put back without the private key, only when it needs one", { skip: posix || mustRun("tools", noAge) }, () => {
  const id = path.join(root, "cle-maj.txt"), copy = path.join(root, "avant-maj.tar");
  assert.equal(spawnSync("age-keygen", ["-o", id]).status, 0);
  const recipient = spawnSync("age-keygen", ["-y", id], { encoding: "utf8" }).stdout.trim();
  const b = backupWith({ SKLUBOT_BACKUP_AGE_RECIPIENT: recipient }, ["--copie-locale", copy]);
  assert.match(b.name, /\.tar\.age$/);
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  const good = run("restore.sh", [copy], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(good.status, 0, good.out);
  rmSync(copy);
  // With a passphrase this server opens its own archive: no clear copy.
  backupWith({ SKLUBOT_BACKUP_PASSPHRASE_FILE: pass }, ["--copie-locale", copy]);
  assert.ok(!existsSync(copy));
});

test("--remote without encryption is refused before anything is read, and says what to do", { skip: posix }, () => {
  const dir = path.join(root, "refus");
  for (const [args, env] of [[["--remote", "rsync:sauvegarde@exemple.invalid:/srv"], {}], [[], { SKLUBOT_BACKUP_REMOTE: "rclone:essai:sklubot" }]] as [string[], Record<string, string>][]) {
    const r = run("backup.sh", [dir, ...args], env);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.stderr, /refusée/);
    for (const step of ["SKLUBOT_BACKUP_AGE_RECIPIENT", "SKLUBOT_BACKUP_PASSPHRASE_FILE", "--remote \"\"", "docs/SAUVEGARDE.md"]) assert.ok(r.stderr.includes(step), `names ${step}:\n${r.stderr}`);
    assert.ok(!existsSync(sent), "nothing was sent");
    assert.ok(!/VACUUM|tar czf/.test(r.calls), "nothing was copied either");
    assert.deepEqual(archivesIn(dir), []);
    assert.equal(saved().ok, false, "the monitoring knows this backup was not made");
  }
  // With a key: the encrypted archive leaves, and only it.
  const ok = backupWith({ SKLUBOT_BACKUP_PASSPHRASE_FILE: pass }, ["--remote", "rsync:sauvegarde@exemple.invalid:/srv"]);
  assert.equal(readFileSync(sent, "utf8").trim(), `rsync -a ${ok.file} sauvegarde@exemple.invalid:/srv/`);
  // An empty --remote turns the copy of the settings off for one run.
  backupWith({ SKLUBOT_BACKUP_REMOTE: "rclone:essai:sklubot" }, ["--remote", ""]);
  assert.ok(!existsSync(sent));
});

test("a key that cannot encrypt stops the backup at once, never a clear archive instead", { skip: posix }, () => {
  const dir = path.join(root, "mauvaise-cle");
  const empty = path.join(root, "vide.txt");
  writeFileSync(empty, "");
  for (const env of [{ SKLUBOT_BACKUP_PASSPHRASE_FILE: path.join(root, "absent.txt") }, { SKLUBOT_BACKUP_PASSPHRASE_FILE: empty }, { SKLUBOT_BACKUP_AGE_RECIPIENT: "age1pasunecle" }] as Record<string, string>[]) {
    const r = run("backup.sh", [dir], env);
    assert.notEqual(r.status, 0, r.out);
    assert.ok(!/VACUUM|tar czf/.test(r.calls), `refused before copying anything:\n${r.out}`);
    assert.deepEqual(archivesIn(dir), []);
  }
});

test("without a key the archive stays a plain .tar, said clearly, and still restores", { skip: posix }, () => {
  const b = backupWith({});
  assert.match(b.name, /\.tar$/);
  assert.match(b.r.stdout, /N'EST PAS chiffrée/);
  assert.match(b.r.calls, /tar czf \/b\/data\.tar\.gz .*--exclude="\.\/server\.lock\*"/, "the running server's lock is not data (datalock.ts)");
  assert.equal(saved().encrypted, "none");
  const good = run("restore.sh", [b.file], { SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(good.status, 0, good.out);
  assert.match(good.calls, /essai_data:\/data .*tar xzf \/b\/data\.tar\.gz.*rm -f \/data\/server\.lock\*/, "nor is the one of an archive made before");
});

test("the rotation counts the clear and the encrypted archives together", { skip: posix }, () => {
  const dir = path.join(root, "rotation");
  mkdirSync(path.join(dir, "secrets"), { recursive: true });
  for (const f of ["20250101-030000.tar", "20250102-030000.tar.age", "20250110-030000.tar.enc", "20250111-030000.tar"]) writeFileSync(path.join(dir, `sklubot-sauvegarde-${f}`), "");
  writeFileSync(path.join(dir, "secrets", "sklubot-secrets-20250101-030000.env"), "");
  const r = run("backup.sh", [dir, "--keep-daily", "2", "--keep-weekly", "1"], { SKLUBOT_BACKUP_PASSPHRASE_FILE: pass });
  assert.equal(r.status, 0, r.out);
  const left = archivesIn(dir);
  assert.deepEqual(left.slice(0, 2), ["sklubot-sauvegarde-20250110-030000.tar.enc", "sklubot-sauvegarde-20250111-030000.tar"]);
  assert.equal(left.length, 3, left.join(" "));
  assert.deepEqual(readdirSync(path.join(dir, "secrets")), [], "the clear secrets of a removed archive go with it");
  assert.match(r.stdout, /1 ancienne\(s\) archive\(s\) NON chiffrée\(s\)/, "the clear archives still there are named");
});
