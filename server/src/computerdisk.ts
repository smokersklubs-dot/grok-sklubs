import { existsSync } from "node:fs";
import { config } from "./config.js";
import { q } from "./db.js";
import { checkDisk, diskShare } from "./disk.js";
import { isFreeKey } from "./freecomputers.js";
import { adminLog, bytesText, computerStorageRefusal, hm, postStopNotice, setComputerStorage, storageBytes, storageFolders, storageFull, storageLimitOf, storageUncounted } from "./hosted.js";
import { allMachines, checkName, containerOfKey, diskBox, docker, dropContainer, libraryMount, linuxScreen, machineMembers, onComputerErased, parseDockerSize, setWakeGate, volumeOf } from "./linux.js";
import { noteSignal } from "./sentinel/signals.js";
import { sharedComputers } from "./sharedcomputers.js";
import { bots, rows, users, type BotRecord } from "./store.js";

/**
 * Hosted mode: what a computer keeps on its own disk counts in its account's storage. The home volume (/root) and the
 * container's own layer are on the server's disk but outside the libraries hosted.ts walks, and nothing else limits them
 * unless the host has volume quotas (docs/CAPACITE.md: a separate partition is the operator's to set up).
 *
 *  - Each computer that is on is measured every five minutes, at once when the server loses room quickly (diskwatch.ts).
 *    Always from outside: a throwaway container that sees the home volume read-only, and Docker's own count for the
 *    layer (plus the few files it mounts there itself). The computer's programs belong to its bot and are not asked.
 *  - Each computer has a free share (COMPUTER_HOME_FREE_MB, 2 GB: browser, tools, sign-ins); only what is past it counts.
 *  - Past the plan's storage (with 10 % of tolerance), the account's computers are turned off, even while they work, and
 *    are not started again until there is room. The bot's chat says it with the list of its biggest files, which can be
 *    deleted without starting the computer (disk.ts); the administration log and the Sentinelle tell the operator.
 *  - Nothing is deleted, but for a container whose own layer (what was installed outside /root) is what takes the room:
 *    it is made again from the image, as when a computer's settings change; its home volume and library stay.
 * Operators, self-hosted servers and plans without a storage limit are not concerned.
 */
q.run(`CREATE TABLE IF NOT EXISTS computer_disk (
  key TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  home INTEGER NOT NULL DEFAULT 0, layer INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
)`);
interface Row { key: string; user_id: string; home: number; layer: number; at: number }
const EVERY_MS = 5 * 60_000;
const AGAIN_MS = 45_000;
const TOLERANCE = 1.1;
/** A layer this big is given back when the account is over its storage. */
const BIG_LAYER = 500e6;
/** An account's libraries, when they hold too many files for hosted.ts to walk: kept in the same table under this key. */
const librariesKey = (userId: string) => `libraries:${userId}`;

const rowsOf = (userId: string) => q.all<Row>("SELECT * FROM computer_disk WHERE user_id = ? AND key != ?", userId, librariesKey(userId));
const rowOf = (key: string) => q.get<Row>("SELECT * FROM computer_disk WHERE key = ?", key);
const pastFree = (r: Pick<Row, "home" | "layer">) => Math.max(0, r.home + r.layer - config.computerHomeFreeMb * 1024 * 1024);
const save = (key: string, userId: string, home: number, layer: number, at: number) =>
  q.run("INSERT INTO computer_disk (key, user_id, home, layer, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET user_id = excluded.user_id, home = excluded.home, layer = excluded.layer, at = excluded.at", key, userId, Math.round(home), Math.round(layer), at);
const forget = (key: string) => q.run("DELETE FROM computer_disk WHERE key = ?", key);
onComputerErased(forget);
setComputerStorage({
  computers: (userId) => rowsOf(userId).reduce((n, r) => n + pastFree(r), 0),
  libraries: (userId) => rowOf(librariesKey(userId))?.home ?? 0,
});

/** The sum of `du -s -k` over folders mounted read-only in a throwaway container, in bytes; null when it could not be read. */
async function outsideBytes(mounts: string[], paths: string[]): Promise<number | null> {
  // A file that goes away meanwhile makes du end with an error after a good total: the totals are what counts.
  const r = await diskBox(mounts, "du", ["-s", "-x", "-k", ...paths]);
  const sizes = [...r.stdout.toString("utf8").matchAll(/^(\d+)\t/gm)].map((m) => Number(m[1]) * 1024);
  return sizes.length === paths.length ? sizes.reduce((a, b) => a + b, 0) : null;
}

/** The files Docker mounts in each container from the server's disk: its own count of the container leaves them out. */
const MOUNTED = ["/etc/hosts", "/etc/hostname", "/etc/resolv.conf"];
/** Their size, read where `docker cp` begins its tar (an extended header first past 8 GB); the copy is cut there. */
async function mountedBytes(name: string): Promise<number> {
  let total = 0;
  for (const file of MOUNTED) {
    let head = Buffer.alloc(0);
    await docker(["cp", `${name}:${file}`, "-"], { timeoutMs: 8000, output: async (chunk) => { head = Buffer.concat([head, chunk]); if (head.length >= 1024) throw new Error("read"); } });
    if (head.length < 1024) continue;
    const size = head[156] === 0x78 ? /^\d+ size=(\d+)$/m.exec(head.toString("latin1", 512, 1024))?.[1] : String(parseInt(head.toString("latin1", 124, 136), 8));
    total += Number(size) || 0;
  }
  return total;
}

/** Measures one computer and keeps the result; a measure that fails leaves the last one. */
async function measureComputer(key: string, userId: string, at: number): Promise<void> {
  if ((await docker(["volume", "inspect", "--format", "{{.Name}}", volumeOf(key)], { timeoutMs: 8000 })).code !== 0) return void forget(key);
  const name = containerOfKey(key);
  const ps = await docker(["ps", "-a", "--size", "--filter", "label=sklubot=desktop", "--filter", `name=${name}`, "--format", "{{.Names}}\t{{.Size}}"], { timeoutMs: 60_000 });
  const line = ps.stdout.toString("utf8").split("\n").map((l) => l.split("\t")).find(([n]) => n === name);
  const layer = ps.code === 0 ? parseDockerSize(line?.[1] ?? "") + (line ? await mountedBytes(name) : 0) : rowOf(key)?.layer ?? 0;
  const home = await outsideBytes(["--name", checkName(key), "-v", `${volumeOf(key)}:/m/home:ro`], ["/m/home"]);
  const known = rowOf(key);
  if (home === null) console.error(`[computer storage] ${name}: its home folder could not be measured`);
  // Not measured and not known: wiped meanwhile, or tried again at the next round.
  if (users.byId(userId) && (home !== null || known)) save(key, userId, home ?? known!.home, layer, at);
}
async function measureLibraries(userId: string, at: number): Promise<void> {
  const dirs = storageFolders(userId).filter((d) => existsSync(d));
  const bytes = await outsideBytes(dirs.flatMap((d, i) => libraryMount(d, `/m/${i}`, true)), dirs.map((_, i) => `/m/${i}`));
  if (bytes !== null) save(librariesKey(userId), userId, bytes, 0, at);
}

const refusal = (userId: string, fresh = false) => {
  const limit = storageLimitOf(userId), err = computerStorageRefusal(userId, fresh);
  return err && limit !== null && storageBytes(userId) > limit * TOLERANCE ? err : null;
};

const botOf = (key: string): BotRecord | null => {
  const shared = sharedComputers.byId(key);
  const id = machineMembers(key)[0] ?? key;
  return bots.byId(id) ?? (shared ? bots.primary(shared.userId) : null);
};

/** The account is over its storage: its computers go off, whatever they are doing. */
async function turnOff(userId: string, at: number): Promise<string[]> {
  const on = allMachines().filter((m) => m.userId === userId && m.power === "running").map((m) => m.key);
  const before = storageBytes(userId);
  for (const key of on) await linuxScreen.sleepKey(key).catch((err) => console.error(`[computer storage] ${key}:`, (err as Error)?.message ?? err));
  const remade = new Map<string, number>();
  for (const r of rowsOf(userId)) if (r.layer > BIG_LAYER && pastFree(r) > 0 && (await dropContainer(r.key))) { remade.set(r.key, r.layer); save(r.key, userId, r.home, 0, at); }
  const limit = storageLimitOf(userId) ?? 0, still = refusal(userId);
  adminLog(null, userId, "storage", `${bytesText(before)} kept for a plan of ${bytesText(limit)}: ${on.length} computer(s) turned off`);
  noteSignal("storage_stop", userId, at);
  // A container made again is always said: what was installed in it outside the home folder is gone.
  for (const [key, bytes] of remade) {
    const bot = botOf(key);
    if (bot) rows.append(bot, { kind: "notice", tone: "warn", text: hm(users.localeOf(userId), "This computer had written {size} outside its home folder, more than your plan's storage allows: it was turned off and will be made again from the start. Its home folder and its library are kept; what was installed elsewhere is not.", { size: bytesText(bytes) }) });
  }
  if (!still) return on;
  // Told where the work was, and where most of the room went (that computer may have been off already).
  const biggest = rowsOf(userId).sort((a, b) => pastFree(b) - pastFree(a))[0];
  const chats = new Map([...on, ...(biggest && pastFree(biggest) > 0 ? [biggest.key] : [])].flatMap((key) => { const b = botOf(key); return b ? [[b.id, { bot: b, key }] as const] : []; }));
  for (const { bot, key } of chats.values()) {
    postStopNotice(bot, "limit", { limit: remade.size ? storageFull(limit, storageBytes(userId)) : still });
    // A free computer (freecomputers.ts) is wiped once off: nothing to choose there, and nothing must hold its volume.
    if (!isFreeKey(key)) void checkDisk(bot, { force: true, share: { limit, used: storageBytes(userId) } }).catch((err) => console.error(`[disk ${bot.id}]`, (err as Error)?.message ?? err));
  }
  return on;
}

let sweeping: Promise<string[]> | null = null;
/**
 * One look (every minute, diskwatch.ts): measures the computers that are on and due (`urgent`: all of them), then turns
 * off those of the accounts over their storage. Returns the computers turned off.
 */
export function computerDiskSweep(o: { at?: number; urgent?: boolean } = {}): Promise<string[]> {
  return (sweeping ??= sweep(o.at ?? Date.now(), o.urgent === true).finally(() => { sweeping = null; }));
}
async function sweep(at: number, urgent: boolean): Promise<string[]> {
  const looked = new Set<string>();
  for (const m of allMachines()) {
    if (m.power !== "running" || storageLimitOf(m.userId) === null) continue;
    const r = rowOf(m.key);
    if (r && at - r.at < (urgent ? AGAIN_MS : EVERY_MS)) continue;
    await measureComputer(m.key, m.userId, at);
    looked.add(m.userId);
  }
  const off: string[] = [];
  for (const userId of looked) {
    storageBytes(userId, true);
    if (storageUncounted(userId)) { await measureLibraries(userId, at); storageBytes(userId, true); }
    if (refusal(userId)) off.push(...(await turnOff(userId, at)));
  }
  return off;
}

const again = new Map<string, Promise<void>>();
/** Measures an account's computers that take room again: something may have been deleted since. */
function measureAgain(userId: string): Promise<void> {
  const run = again.get(userId) ?? (async () => {
    for (const r of rowsOf(userId)) if (pastFree(r) > 0) await measureComputer(r.key, userId, Date.now());
    storageBytes(userId, true);
    if (storageUncounted(userId)) { await measureLibraries(userId, Date.now()); storageBytes(userId, true); }
  })().finally(() => again.delete(userId));
  again.set(userId, run);
  return run;
}

setWakeGate("storage", async (userId) => {
  if (!refusal(userId)) return null;
  await measureAgain(userId);
  return refusal(userId);
});
diskShare.again = async (bot) => {
  const limit = storageLimitOf(bot.userId);
  if (limit === null) return null;
  await measureAgain(bot.userId);
  return { limit, used: storageBytes(bot.userId) };
};
