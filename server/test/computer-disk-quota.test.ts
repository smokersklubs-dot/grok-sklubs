import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// What a computer keeps on its own disk counts in its account's storage (computerdisk.ts), against a fake `docker` on
// the PATH that keeps its computers and volumes as files: nothing here needs Docker.
//  - measured from outside the computer (a throwaway container, read-only), never with the computer's own programs;
//  - over the plan's storage, the computer is turned off even while it works, the person and the operator are told, and
//    it is not started again until there is room; nothing is deleted;
//  - its container's log is limited, and the few files Docker keeps for it outside its own disk are counted too;
//  - an existing computer is not started either while the server's own disk is nearly full.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-cdisk-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.DEFAULT_MODEL = "demo:demo";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.HOSTED_MODE = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.OPEN_SIGNUP = "1";
process.env.FREE_PLAN_COMPUTER = "personal";
process.env.DISK_FREE_MIN_MB = "2048";
process.env.COMPUTER_DISK_MIN_MB = "3072";
process.env.COMPUTER_WAIT_SEC = "1";
const S = path.join(root, "docker");
for (const d of ["on", "made", "vol", "layer", "etc"]) mkdirSync(path.join(S, d), { recursive: true });
const bin = path.join(root, "bin");
mkdirSync(bin, { recursive: true });
const log = path.join(root, "docker.log");
writeFileSync(log, "");
writeFileSync(path.join(bin, "docker"), `#!/bin/sh
echo "$*" >> "${log}"
S="${S}"
last() { for a in "$@"; do :; done; echo "$a"; }
case "$1" in
  version) echo 27.0.0;;
  info) echo json-file;;
  cp) f="$S/etc/\${2%%:*}"; case "$2" in *:/etc/hosts) [ -e "$f" ] && cat "$f" && sleep 5;; esac;;
  image) echo "sha256:0123456789abcdef0123";;
  network) echo '{"com.docker.network.bridge.enable_icc":"false"}';;
  ps) for f in "$S"/made/*; do [ -e "$f" ] || continue; n=$(basename "$f"); st=exited; [ -e "$S/on/$n" ] && st=running
        case "$*" in *name=*) case "$*" in *"$n"*) ;; *) continue;; esac;; esac
        case "$*" in *--size*) printf '%s\\t%s\\n' "$n" "$(cat "$S/layer/$n" 2>/dev/null || echo '1MB (virtual 3GB)')";; *) printf '%s\\t%s\\n' "$n" "$st";; esac
      done;;
  volume) n=$(last "$@"); case "$2" in rm) rm -f "$S/vol/$n";; *) [ -e "$S/vol/$n" ] && echo "$n" || exit 1;; esac;;
  inspect) n=$(last "$@"); [ -e "$S/made/$n" ] || { echo "No such object" >&2; exit 1; }
      case "$*" in *Labels*) echo '{}';; *) [ -e "$S/on/$n" ] && echo true || echo false;; esac;;
  start) n=$(last "$@"); : > "$S/on/$n";;
  stop) n=$(last "$@"); rm -f "$S/on/$n";;
  rm) n=$(last "$@"); case "$*" in *" -f "*) ;; *) [ -e "$S/on/$n" ] && exit 1;; esac; rm -f "$S/on/$n" "$S/made/$n" "$S/layer/$n";;
  run) case "$*" in
      *disk-check*) for f in "$S"/vol/*; do n=$(basename "$f"); case "$*" in *"$n:"*) printf '%s\\t/m/home\\n' "$(cat "$f")";; esac; done;;
      *) n=$(echo "$*" | sed 's/.*--name \\([^ ]*\\) .*/\\1/'); : > "$S/made/$n"; : > "$S/on/$n"; v="sklubot-home-\${n#sklubot-}"; [ -e "$S/vol/$v" ] || echo 200000 > "$S/vol/$v";;
    esac;;
esac
exit 0
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
const GB = 1024 ** 3, KB_PER_GB = 1024 * 1024;

const { q } = await import("../src/db.js");
const { users, bots } = await import("../src/store.js");
const { initComputer, workspaceOf } = await import("../src/computer.js");
const { linuxShell, linuxScreen, machineInfo, containerName } = await import("../src/linux.js");
const { setDiskProbe } = await import("../src/computerguard.js");
const { diskCheck } = await import("../src/diskwatch.js");
const hosted = await import("../src/hosted.js");
const { DETECTORS } = await import("../src/sentinel/detectors.js");

const owner = users.create("owner@example.test", "Owner", "x", "fr");
const customer = users.create("customer@example.test", "Client", "x", "fr");
const other = users.create("other@example.test", "Autre", "x", "en");
hosted.subscriptions.start(customer.id, "free"); // 1 GB of storage
hosted.subscriptions.start(other.id, "free");
const bot = bots.create(customer.id, { name: "Rempli", primary: true });
const honest = bots.create(other.id, { name: "Honest", primary: true });
const mine = bots.create(owner.id, { name: "Proprio", primary: true });
const own = (b: { id: string; userId: string }) => [b.id, b.userId, workspaceOf(b.id)] as const;
const volume = (id: string, kb: number) => writeFileSync(path.join(S, "vol", `sklubot-home-${id}`), String(kb));
const running = (id: string) => existsSync(path.join(S, "on", containerName(id)));
const shell = (b: { id: string; userId: string }) => linuxShell(...own(b), "true", 10);
const notices = (id: string) => q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'notice' ORDER BY seq", id).map((r) => JSON.parse(r.body));
const skip = process.platform === "win32" ? "Windows host: the fake docker is a script run by its name" : false;
let clock = Date.now();
/** One minute of the disk watchdog, with plenty of room on the server unless said otherwise. */
const minute = (free = 80 * GB) => diskCheck({ free, at: (clock += 6 * 60_000) });

setDiskProbe(() => 80 * GB);
await initComputer(new Map([[bot.id, customer.id], [honest.id, other.id], [mine.id, owner.id]]));

test("a computer over its plan's storage is turned off even while it works, and is not started again until there is room", { skip }, async () => {
  for (const b of [bot, honest, mine]) await shell(b);
  const release = linuxScreen.hold(bot.id); // a turn is under way on it
  await minute();
  assert.ok(running(bot.id) && running(honest.id) && running(mine.id), "an ordinary home folder (browser, tools) never counts against a small plan");
  volume(bot.id, 40 * KB_PER_GB);
  volume(mine.id, 40 * KB_PER_GB);
  writeFileSync(log, "");
  await minute();
  assert.equal(running(bot.id), false, "turned off although busy");
  assert.ok(running(honest.id), "nobody else's computer is touched");
  assert.ok(running(mine.id), "an operator has no plan and no limit");
  release();
  const measures = calls().filter((c) => c.includes("disk-check"));
  assert.ok(measures.some((c) => c.includes(`sklubot-home-${bot.id}:/m/home:ro`) && c.includes("--network none") && c.includes("--cap-drop ALL")), "read from outside, read-only");
  assert.ok(!calls().some((c) => c.startsWith("exec") && /\bdu\b/.test(c)), "never measured with the computer's own programs");
  // Nothing deleted; the person knows why and what to do; the operator sees it.
  assert.ok(existsSync(path.join(S, "vol", `sklubot-home-${bot.id}`)));
  const told = notices(bot.id).at(-1);
  assert.match(told.text, /stockage de ton offre/i);
  assert.equal(told.action.limit, "storage");
  assert.equal(q.all("SELECT 1 FROM admin_audit WHERE target_id = ? AND action = 'storage'", customer.id).length, 1);
  const seen = await DETECTORS.find((d) => d.name === "computer_storage")!.run({ now: clock });
  assert.deepEqual(seen.map((o) => [o.severity, o.count]), [["warn", 1]], "and the Sentinelle tells whoever watches the server");
  assert.ok(hosted.storageBytes(customer.id) > 30e9, "counted in the account's storage");
  // It does not start again…
  await assert.rejects(shell(bot), (e: Error) => e.name === "PlanLimitError" && /storage/.test(e.message));
  assert.equal(running(bot.id), false);
  await minute();
  assert.equal(notices(bot.id).filter((n) => n.action?.limit === "storage").length, 1, "said once, not every minute");
  // …until the person has made room (done from the library or the card, with the computer off).
  volume(bot.id, 300_000);
  await shell(bot);
  assert.ok(running(bot.id));
});

test("what a computer writes outside its home folder counts too: its container is made again, its home folder and library stay", { skip }, async () => {
  writeFileSync(path.join(S, "layer", containerName(bot.id)), "38GB (virtual 41GB)");
  await minute();
  assert.equal(running(bot.id), false);
  assert.equal(existsSync(path.join(S, "made", containerName(bot.id))), false, "the container is removed: that is what held the space");
  assert.ok(existsSync(path.join(S, "vol", `sklubot-home-${bot.id}`)), "never the home volume");
  await shell(bot);
  assert.ok(running(bot.id), "the account is under its storage again: it may go on at once");
});

test("the files Docker mounts in a container (/etc/hosts…) are on the server's disk too: they count, read by their size only", { skip }, async () => {
  assert.ok(running(bot.id));
  // What `docker cp <name>:/etc/hosts -` answers past 8 GB (Docker 29): a tar with the size in an extended header first.
  const header = Buffer.alloc(1024);
  header.write("PaxHeaders.0/hosts", 0);
  header.write("00000000024", 124);
  header.write("x", 156);
  header.write("20 size=38000000000\n", 512);
  writeFileSync(path.join(S, "etc", containerName(bot.id)), Buffer.concat([header, Buffer.alloc(200_000)]));
  const from = Date.now();
  await minute();
  assert.equal(running(bot.id), false);
  assert.ok(Date.now() - from < 4000, "the content is not read");
  assert.equal(existsSync(path.join(S, "made", containerName(bot.id))), false, "they go with the container");
  rmSync(path.join(S, "etc", containerName(bot.id)));
  await shell(bot);
  assert.ok(running(bot.id));
});

test("a container made again is always said, also when the account is still over its storage", { skip }, async () => {
  writeFileSync(path.join(S, "layer", containerName(bot.id)), "38GB (virtual 41GB)");
  volume(bot.id, 40 * KB_PER_GB);
  await minute();
  assert.equal(existsSync(path.join(S, "made", containerName(bot.id))), false);
  const told = notices(bot.id).slice(-2);
  assert.ok(told.some((n) => /hors de son dossier personnel/.test(n.text)), JSON.stringify(told));
  const full = told.find((n) => n.action?.limit === "storage");
  assert.ok(full);
  assert.doesNotMatch(full.text, /Rien n'a été supprimé/, "what was installed elsewhere is gone: not said otherwise");
  volume(bot.id, 300_000);
  await shell(bot);
});

test("a computer's container log is limited: it is on the server's disk and no measure sees it", { skip }, () => {
  const made = calls().filter((c) => c.startsWith("run -d"));
  assert.ok(made.length);
  for (const c of made) assert.match(c, / --log-opt max-size=\d+m /);
});

test("a sudden loss of room is looked at right away, not at the next round", { skip }, async () => {
  await diskCheck({ free: 80 * GB, at: (clock += 6 * 60_000) });
  volume(bot.id, 30 * KB_PER_GB);
  await diskCheck({ free: 80 * GB, at: (clock += 60_000) });
  assert.ok(running(bot.id), "measured five minutes ago at most: nothing new to see");
  await diskCheck({ free: 50 * GB, at: (clock += 60_000) });
  assert.equal(running(bot.id), false, "30 GB went in a minute");
  volume(bot.id, 300_000);
});

test("an existing computer is not started while the server's disk is nearly full", { skip }, async () => {
  await linuxScreen.sleep(honest.id);
  setDiskProbe(() => 300 * 1024 * 1024);
  try {
    await assert.rejects(shell(honest), (e: Error) => e.name === "ComputerDiskFullError" && /300 MB free/.test(e.message));
    assert.equal(running(honest.id), false);
  } finally { setDiskProbe(() => 80 * GB); }
  await shell(honest);
  assert.ok(running(honest.id));
  assert.equal(machineInfo(honest.id)?.power, "running");
});

test.after(() => { setDiskProbe(null); rmSync(root, { recursive: true, force: true }); });
