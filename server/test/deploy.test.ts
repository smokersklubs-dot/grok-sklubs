import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// deploy/uninstall.sh (B-11) against a fake "docker" that answers from a list of what a Sklubot install created and
// writes down every command it receives. The real Docker of this machine is never touched.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(repo, "deploy", "uninstall.sh");

function setup() {
  const root = mkdtempSync(path.join(tmpdir(), "sklubot-uninstall-"));
  const bin = path.join(root, "bin");
  const install = path.join(root, "sklubot");
  mkdirSync(bin); mkdirSync(install);
  writeFileSync(path.join(install, "docker-compose.vps.yml"), "services: {}\n");
  writeFileSync(path.join(install, ".env"), "SKLUBOT_SESSION_SECRET=x\n");
  const log = path.join(root, "docker.log");
  // Canned answers: two bot computers, the four app containers, volumes, networks, images — plus things that are not ours.
  writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env bash
echo "$*" | head -n1 >> "${log}"
case "$*" in
  "ps -a --filter label=sklubot=desktop --format {{.Names}}") grep -q "rm -f sklubot-bot_a" "${log}" 2>/dev/null || printf 'sklubot-bot_a\\nsklubot-bot_b\\n' ;;
  "ps -a --filter label=com.docker.compose.project=sklubot --format {{.Names}}") grep -q "rm -f sklubot-sklubot-1" "${log}" 2>/dev/null || printf 'sklubot-sklubot-1\\nsklubot-docker-proxy-1\\nsklubot-caddy-1\\nsklubot-desktop-image-1\\n' ;;
  "volume ls -q") grep -q "volume rm -f sklubot_data" "${log}" 2>/dev/null && echo other_volume || printf 'sklubot_data\\nsklubot-home-bot_a\\nsklubot-home-bot_b\\nsklubot_caddy_data\\nsklubot_caddy_config\\nother_volume\\n' ;;
  "network ls --format {{.Name}}") grep -q "network rm sklubot_net" "${log}" 2>/dev/null && echo bridge || printf 'bridge\\nsklubot_net\\nsklubot_docker\\n' ;;
  "image ls --format {{.Repository}}:{{.Tag}}") printf 'sklubot-server:latest\\nsklubot-desktop:latest\\ntecnativa/docker-socket-proxy:v0.5.0\\ncaddy:2\\npostgres:16\\n' ;;
  "image rm caddy:2") echo "image is being used by running container" >&2; exit 1 ;;
  "run --rm -v sklubot_data:/data sklubot-server node --no-warnings -e"*) printf '{"integrity":"ok","userVersion":2,"counts":{"users":1,"bots":2,"rows":3}}' ;;
esac
exit 0
`);
  chmodSync(path.join(bin, "docker"), 0o755);
  const run = (args: string[], input = "", env: Record<string, string> = {}) => spawnSync("bash", [script, ...args], {
    input, encoding: "utf8", timeout: 30_000,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SKLUBOT_DIR: install, SKLUBOT_ALLOW_NONROOT: "1", SKLUBOT_BACKUP_DIR: path.join(root, "backups"), ...env },
  });
  const commands = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
  return { root, install, run, commands };
}

test("B-11: --dry-run lists everything Sklubot created and removes nothing", () => {
  const t = setup();
  const r = t.run(["--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  for (const item of ["sklubot-bot_a", "sklubot-bot_b", "sklubot-sklubot-1", "sklubot-docker-proxy-1", "sklubot-caddy-1", "sklubot_data", "sklubot-home-bot_a", "sklubot_caddy_data", "sklubot_caddy_config", "sklubot_net", "sklubot_docker", "sklubot-server:latest", "sklubot-desktop:latest", "tecnativa/docker-socket-proxy:v0.5.0", t.install])
    assert.ok(r.stdout.includes(item), `lists ${item}`);
  for (const other of ["other_volume", "postgres:16", "bridge"]) assert.ok(!r.stdout.includes(other), `leaves ${other} out`);
  assert.match(r.stdout, /Mode essai : rien n'a été supprimé/);
  assert.deepEqual(t.commands().filter((c) => /^(rm|stop|volume rm|network rm|image rm|compose)/.test(c)), [], "no removal command at all");
  assert.ok(existsSync(t.install));
});

test("B-11: without OUI nothing is removed", () => {
  const t = setup();
  const r = t.run(["--no-backup"], "oui\n");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Annulé : rien n'a été supprimé/);
  assert.deepEqual(t.commands().filter((c) => /^(rm|stop|volume rm|network rm|image rm)/.test(c)), []);
  assert.ok(existsSync(t.install));
});

test("B-11: with OUI it stops the bots' computers first, then removes the app, volumes, networks, images and the folder", () => {
  const t = setup();
  const r = t.run(["--no-backup"], "OUI\n");
  const cmds = t.commands().filter((c) => /^(rm|stop|volume rm|network rm|image rm)/.test(c));
  const at = (c: string) => cmds.indexOf(c);
  assert.ok(at("stop -t 5 sklubot-bot_a") >= 0 && at("stop -t 5 sklubot-bot_a") < at("stop -t 10 sklubot-sklubot-1"), "bots first");
  assert.ok(at("rm -f sklubot-docker-proxy-1") >= 0, "the socket proxy goes");
  assert.ok(at("volume rm -f sklubot_data") > at("rm -f sklubot-sklubot-1"));
  for (const v of ["sklubot-home-bot_a", "sklubot-home-bot_b", "sklubot_caddy_data", "sklubot_caddy_config"]) assert.ok(at(`volume rm -f ${v}`) >= 0, v);
  assert.ok(at("network rm sklubot_net") >= 0 && at("network rm sklubot_docker") >= 0);
  assert.ok(at("image rm sklubot-desktop:latest") >= 0);
  assert.equal(cmds.some((c) => /other_volume|postgres|bridge/.test(c)), false, "nothing that is not Sklubot's");
  assert.equal(existsSync(t.install), false, "the install folder is gone");
  assert.match(r.stdout, /✓ volume sklubot_data/);
  assert.match(r.stdout, /image caddy:2 \(encore utilisée par un autre conteneur\)/);
  assert.match(r.stdout, /Plus rien de Sklubot ne tourne ni n'est stocké ici/);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // Run again: nothing left, no error.
  const again = t.run(["--no-backup"], "OUI\n");
  assert.equal(again.status, 0);
});

test("B-11: the backup is offered first and runs before anything is removed", () => {
  const t = setup();
  const r = t.run([], "", { SKLUBOT_BACKUP: "1", SKLUBOT_CONFIRM: "OUI" });
  // The fake docker copies nothing, but backup.sh still writes its (empty) archive: the order is what matters here.
  const cmds = t.commands();
  const firstRemoval = cmds.findIndex((c) => /^(rm -f|volume rm|network rm)/.test(c));
  const backupStep = cmds.findIndex((c) => c.startsWith("volume inspect sklubot_data"));
  assert.ok(backupStep >= 0, "backup.sh ran");
  assert.ok(firstRemoval > backupStep, "removal only after the backup");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const kept = readdirSync(path.join(t.root, "backups"));
  assert.ok(kept.some((f) => /^sklubot-sauvegarde-.*\.tar$/.test(f)), "the archive is kept outside the install folder");
  assert.ok(kept.some((f) => f.startsWith("sklubot-env-")), "with a copy of .env");
});

test("B-11: the passphrase that opens the backup is kept when its file goes with the install folder", () => {
  // deploy/backup.sh encrypts the whole archive: without that file, the backup made just before could never be opened.
  const opens = (t: ReturnType<typeof setup>) => {
    const dir = path.join(t.root, "backups"), kept = readdirSync(dir);
    const archive = kept.find((f) => /^sklubot-sauvegarde-.*\.tar\.enc$/.test(f));
    assert.ok(archive, kept.join(" "));
    return kept.filter((f) => f !== archive && spawnSync("bash", ["-c", 'set -o pipefail; openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$1" -in "$2" 2>/dev/null | tar tf - >/dev/null 2>&1', "sh", path.join(dir, f), path.join(dir, archive)]).status === 0);
  };
  const inside = setup();
  const pass = path.join(inside.install, "phrase-de-passe");
  writeFileSync(pass, "une phrase de passe d'essai\n");
  const r = inside.run([], "", { SKLUBOT_BACKUP: "1", SKLUBOT_CONFIRM: "OUI", SKLUBOT_BACKUP_PASSPHRASE_FILE: pass });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(pass), false, "the install folder is gone");
  const kept = opens(inside);
  assert.equal(kept.length, 1, "one file kept beside the archive opens it");
  assert.equal(statSync(path.join(inside.root, "backups", kept[0])).mode & 0o777, 0o600);
  assert.ok(r.stdout.includes(kept[0]), "and its name is said");
  // Kept elsewhere by its owner: not copied beside the archive.
  const outside = setup();
  const own = path.join(outside.root, "phrase-ailleurs");
  writeFileSync(own, "une phrase de passe d'essai\n");
  assert.equal(outside.run([], "", { SKLUBOT_BACKUP: "1", SKLUBOT_CONFIRM: "OUI", SKLUBOT_BACKUP_PASSPHRASE_FILE: own }).status, 0);
  assert.deepEqual(opens(outside), []);
  assert.ok(existsSync(own));
});

/** Every Compose file that starts the server, and that service (the Docker proxy uses the same image, with a command of its own). */
function serverServices(): { file: string; name: string; body: string }[] {
  const files = [repo, path.join(repo, "deploy")].flatMap((dir) => readdirSync(dir).filter((f) => /^docker-compose\..*\.yml$/.test(f)).map((f) => path.join(dir, f)));
  return files.flatMap((file) => {
    const text = `${readFileSync(file, "utf8").replace(/\r\n/g, "\n").split(/^services:\n/m)[1]?.split(/^\S/m)[0] ?? ""}`;
    return text.split(/^(?=  [\w-]+:\n)/m).flatMap((body) => {
      const name = /^  ([\w-]+):\n/.exec(body)?.[1];
      return name && body.includes("dockerfile: Dockerfile.production") && !body.includes("dockerproxy.js") ? [{ file: path.relative(repo, file), name, body }] : [];
    });
  });
}

test("every Compose file gives the server longer to stop than it takes to park its turns (Compose's default is 10 s)", () => {
  // Cut short, the server does not give its data folder back: the next one waits for the lock to expire (datalock.ts).
  const services = serverServices();
  for (const file of ["docker-compose.vps.yml", "docker-compose.coolify.yml", "docker-compose.preprod.yml", "deploy/docker-compose.qwen-test.coolify.yml"])
    assert.ok(services.some((s) => s.file === file), `${file} starts the server`);
  const guard = readFileSync(path.join(repo, "server", "src", "agent", "restartguard.ts"), "utf8");
  const parking = Number(/GRACEFUL_STOP_SEC \?\? (\d+)/.exec(guard)?.[1]);
  assert.ok(parking > 0, "restartguard.ts names its default");
  for (const s of services) {
    const grace = Number(/^    stop_grace_period: (\d+)s$/m.exec(s.body)?.[1] ?? 10);
    assert.ok(grace >= parking + 5, `${s.file}: Docker kills ${s.name} after ${grace} s, its turns may take ${parking} s to reach a safe point`);
    // The lock tells two servers apart by their machine's name: a fixed one would hide a second server.
    assert.doesNotMatch(s.body, /^    hostname:/m, `${s.file}: ${s.name} keeps the name Docker gives it`);
  }
});

test("bots-firewall.sh persist puts the rules back even when its service is already on (the Docteur gives this one command)", () => {
  // systemd starts nothing for a unit that is already active, and this one stays active once run (RemainAfterExit=yes).
  const persist = /^  persist\)\n([\s\S]*?)^    ;;$/m.exec(readFileSync(path.join(repo, "deploy", "bots-firewall.sh"), "utf8").replace(/\r\n/g, "\n"))?.[1] ?? "";
  assert.match(persist, /RemainAfterExit=yes/);
  assert.match(persist, /^    systemctl enable (--now )?sklubot-bots-firewall\.service$/m);
  assert.match(persist, /^    systemctl restart sklubot-bots-firewall\.service$/m);
});
