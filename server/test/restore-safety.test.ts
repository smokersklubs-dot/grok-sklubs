import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";

// D-13 (docs/release/RECETTE.md): deploy/restore.sh on a machine shared with other installs. It must use the same
// settings as deploy/backup.sh (SKLUBOT_DATA_VOLUME, SKLUBOT_HOME_PREFIX), show what it will replace, refuse without an
// explicit « OUI », touch only this install's volumes (its data volume and the homes listed in the archive), keep what
// it replaces aside (volumes « avant-restauration-<date>-<nom> ») and never delete another install's volumes or
// computers. Everything here uses test names; the real install's volumes are never touched: the first run is a refusal
// that must already name the test volume, so an old script that ignores SKLUBOT_DATA_VOLUME stops the test there.
// Needs Docker and an image with sh and tar (SKLUBOT_TEST_APP_IMAGE, else "sklubot-server").
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const docker = (...args: string[]) => spawnSync("docker", args, { encoding: "utf8", timeout: 120_000 });
const IMG = process.env.SKLUBOT_TEST_APP_IMAGE || "sklubot-server";
const hasDocker = docker("info").status === 0;
const hasImage = hasDocker && docker("image", "inspect", IMG).status === 0;
const skip = !hasDocker ? "Docker is not available" : !hasImage ? `no Sklubot server image (${IMG})` : false;

const id = `t${Date.now().toString(36)}${process.pid}`;
const VOL = `sklubot_test_rdata_${id}`;
const HOMEP = `sklubot-testhome-${id}-`;
const HOME1 = `${HOMEP}bot1`; // in the archive: replaced, the old one kept aside
const HOME2 = `${HOMEP}bot2`; // this install, not in the archive: left as it is
const OTHER = `sklubot-othertest-home-${id}`; // another install's computer: never touched
const BOTC = `sklubot-test-rbot1-${id}`;
const OTHERC = `sklubot-test-rother-${id}`;
const root = mkdtempSync(path.join(tmpdir(), "sklubot-restore-"));
const env = { ...process.env, SKLUBOT_DATA_VOLUME: VOL, SKLUBOT_HOME_PREFIX: HOMEP, SKLUBOT_TOOL_IMAGE: IMG, SKLUBOT_APP_IMAGE: IMG, SKLUBOT_ENV_FILE: path.join(root, "no.env") };
const restore = (archive: string, extra: Record<string, string> = {}, input = "") =>
  spawnSync("bash", [path.join(repo, "deploy", "restore.sh"), archive], { encoding: "utf8", timeout: 300_000, input, env: { ...env, ...extra } });
const read = (vol: string, file: string) => docker("run", "--rm", "-v", `${vol}:/v:ro`, IMG, "cat", `/v/${file}`).stdout.trim();
const asideOf = (name: string) => docker("volume", "ls", "-q", "--filter", `name=^avant-restauration-.*-${name}$`).stdout.trim().split("\n").filter(Boolean);

after(() => {
  rmSync(root, { recursive: true, force: true });
  if (skip) return;
  docker("rm", "-f", BOTC, OTHERC);
  const aside = [VOL, HOME1, HOME2].flatMap(asideOf);
  docker("volume", "rm", "-f", VOL, HOME1, HOME2, OTHER, `${HOMEP}stranger`, ...aside);
});

/** An archive in the format of deploy/backup.sh (format 2): data.tar.gz, db.sqlite, homes/, manifest, SHA256SUMS. */
function archive(name: string, homes: string[]): string {
  const w = path.join(root, name);
  mkdirSync(path.join(w, "data", "workspaces"), { recursive: true });
  mkdirSync(path.join(w, "homes"), { recursive: true });
  writeFileSync(path.join(w, "data", "workspaces", "nouveau.txt"), "restauré");
  writeFileSync(path.join(w, "db.sqlite"), "base de la sauvegarde");
  writeFileSync(path.join(w, "manifest.json"), `{"format":2,"dbPath":"sklubot.db","homes":${homes.length}}\n`);
  const sh = (c: string) => assert.equal(spawnSync("sh", ["-c", c], { cwd: w, encoding: "utf8" }).status, 0, c);
  sh("tar czf data.tar.gz -C data . && rm -rf data");
  for (const h of homes) {
    mkdirSync(path.join(w, "h", h), { recursive: true });
    writeFileSync(path.join(w, "h", h, "etat.txt"), "home restauré");
    sh(`tar czf homes/${h}.tar.gz -C h/${h} . && rm -rf h/${h}`);
  }
  sh("rmdir h 2>/dev/null; find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS");
  const out = path.join(root, `${name}.tar`);
  sh(`tar cf "${out}" -C "${w}" .`);
  return out;
}

test("restore.sh only replaces this install's volumes, after an explicit OUI, and keeps the old data aside", { skip: mustRun("docker", skip) }, () => {
  for (const [v, content] of [[VOL, "ancien"], [HOME1, "home ancien"], [HOME2, "home pas dans l'archive"], [OTHER, "autre installation"]]) {
    assert.equal(docker("volume", "create", v).status, 0);
    assert.equal(docker("run", "--rm", "-v", `${v}:/v`, IMG, "sh", "-c", `echo "${content}" > /v/etat.txt`).status, 0);
  }
  // A bot computer of this install (uses HOME1) and another install's computer: only the first may be removed.
  for (const [c, v] of [[BOTC, HOME1], [OTHERC, OTHER]]) {
    assert.equal(docker("run", "-d", "--name", c, "--label", "sklubot=desktop", "-v", `${v}:/root`, IMG, "sleep", "600").status, 0);
  }
  const arch = archive("bonne", [HOME1]);

  // 1. No OUI (nothing typed): the plan is shown, then nothing is changed.
  const no = restore(arch);
  assert.notEqual(no.status, 0, no.stdout + no.stderr);
  const plan = no.stdout + no.stderr;
  assert.ok(plan.includes(VOL), `the plan names the data volume (SKLUBOT_DATA_VOLUME):\n${plan}`);
  assert.ok(plan.includes(HOME1), `the plan names the home it replaces:\n${plan}`);
  assert.ok(plan.includes(BOTC), `the plan names the computer it removes:\n${plan}`);
  assert.match(plan, /Rien n'a été changé/);
  assert.ok(!plan.includes(OTHER) && !plan.includes(OTHERC), "another install is not even mentioned");
  assert.equal(read(VOL, "etat.txt"), "ancien");
  assert.equal(docker("inspect", "-f", "{{.State.Running}}", BOTC).stdout.trim(), "true");

  // 2. A wrong answer: refused too.
  const non = restore(arch, {}, "non\n");
  assert.notEqual(non.status, 0);
  assert.equal(read(VOL, "etat.txt"), "ancien");

  // 3. An archive whose homes are not this install's (another prefix): refused before anything is touched.
  const foreign = archive("etrangere", [`sklubot-home-${id}-x`]);
  const f = restore(foreign, { SKLUBOT_RESTORE_YES: "OUI" });
  assert.notEqual(f.status, 0, f.stdout + f.stderr);
  assert.match(f.stderr, /SKLUBOT_HOME_PREFIX/);
  assert.equal(read(VOL, "etat.txt"), "ancien");
  assert.equal(docker("volume", "inspect", `sklubot-home-${id}-x`).status, 1, "no volume created for it");

  // 4. With OUI: restored, the old data kept aside, nothing else touched.
  const yes = restore(arch, { SKLUBOT_RESTORE_YES: "OUI" });
  assert.equal(yes.status, 0, yes.stdout + yes.stderr);
  assert.equal(read(VOL, "workspaces/nouveau.txt"), "restauré");
  assert.equal(read(VOL, "sklubot.db"), "base de la sauvegarde");
  assert.equal(docker("run", "--rm", "-v", `${VOL}:/v:ro`, IMG, "test", "-e", "/v/etat.txt").status, 1, "the old data left the volume");
  const [oldData] = asideOf(VOL);
  assert.ok(oldData, `the old data volume is kept aside:\n${yes.stdout}`);
  assert.equal(read(oldData, "etat.txt"), "ancien");
  assert.ok(yes.stdout.includes(oldData), "the output says where the old data is");
  assert.equal(read(HOME1, "etat.txt"), "home restauré");
  const [oldHome] = asideOf(HOME1);
  assert.ok(oldHome);
  assert.equal(read(oldHome, "etat.txt"), "home ancien");
  assert.equal(read(HOME2, "etat.txt"), "home pas dans l'archive");
  assert.equal(read(OTHER, "etat.txt"), "autre installation");
  assert.equal(docker("inspect", BOTC).status, 1, "this install's computer was removed (the server makes it again)");
  assert.equal(docker("inspect", "-f", "{{.State.Running}}", OTHERC).stdout.trim(), "true", "another install's computer still runs");
});

// The same rules without Docker: a fake « docker » on PATH logs every call (and lists two volumes of another install).
// Runs everywhere, and proves the script never names the default volume nor deletes a volume when the settings differ.
test("restore.sh follows SKLUBOT_DATA_VOLUME and never deletes a volume (fake docker)", { skip: process.platform === "win32" ? "Windows host: restore.sh and its fake docker are POSIX scripts" : false }, () => {
  const bin = path.join(root, "fakebin");
  const log = path.join(root, "docker.log");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "docker"), `#!/bin/sh\necho "docker $*" >> "${log}"\ncase "$1 $2" in "volume ls") echo sklubot-home-bot_a; echo sklubot-home-bot_b ;; esac\nexit 0\n`, { mode: 0o755 });
  const arch = archive("factice", []);
  writeFileSync(log, "");
  const r = spawnSync("bash", [path.join(repo, "deploy", "restore.sh"), arch], {
    encoding: "utf8", timeout: 60_000,
    env: { ...env, PATH: `${bin}:${process.env.PATH}`, SKLUBOT_DATA_VOLUME: "autre_data", SKLUBOT_HOME_PREFIX: "autre-home-", SKLUBOT_RESTORE_YES: "OUI" },
  });
  const calls = spawnSync("cat", [log], { encoding: "utf8" }).stdout;
  assert.ok(!/sklubot_data|sklubot-home-/.test(calls), `only this install's names are used:\n${calls}`);
  assert.ok(!/volume rm/.test(calls), `no volume is deleted:\n${calls}`);
  assert.ok(calls.includes("autre_data"), `the data volume of the settings is used:\n${calls}`);
  assert.ok((r.stdout + r.stderr).includes("autre_data"), "the plan names it");
});
