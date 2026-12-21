import { freeBytesOf } from "./computerguard.js";
import { computerKind } from "./computer.js";
import { computerDiskSweep } from "./computerdisk.js";
import { config } from "./config.js";
import { tr } from "./i18n.js";
import { isSharedMachine, machineMembers, pruneLongAsleep, sleepBiggestIdle } from "./linux.js";
import { membersOf } from "./sharedcomputers.js";
import { bots, rows, users } from "./store.js";

/**
 * M2: the server's disk watchdog. Every minute the free space of the disk holding this server's data (the bots' home
 * volumes and libraries live on the same Docker host) is read; under DISK_FREE_MIN_MB, the awake computer that wrote
 * the most to its own disk and is not busy is put to sleep (linux.ts sleepBiggestIdle) so it stops growing, and its
 * bot's chat gets a notice. At most one computer every five minutes; a busy computer is never stopped by this rule.
 * Hosted mode: the same minute looks after the plans' storage (computerdisk.ts) — every five minutes per computer, at
 * once when the disk is low or lost room quickly — and there a computer over it is turned off even while it works.
 */
export const watchState = { lastActionAt: 0, lastFree: null as number | null, everyMs: 60_000, gapMs: 5 * 60_000 };
/** Room lost in a minute from which the computers are measured without waiting for their turn. */
const FAST_LOSS = 512 * 1024 * 1024;

/** Free bytes on the disk of `dir` (computerguard.ts). */
export const freeBytes = freeBytesOf;

/** One check (exported for tests): what it did, if anything. */
export async function diskCheck(o: { free?: number | null; at?: number } = {}): Promise<{ key: string; bytes: number } | null> {
  if (computerKind() !== "linux") return null;
  const free = o.free === undefined ? freeBytes(config.dataDir) : o.free;
  const at = o.at ?? Date.now();
  const last = watchState.lastFree;
  watchState.lastFree = free;
  const urgent = free !== null && (free < config.diskFreeMinMb * 1024 * 1024 || (last !== null && last - free >= FAST_LOSS));
  await computerDiskSweep({ at, urgent }).catch((err) => console.error("[computer storage]", (err as Error)?.message ?? err));
  if (!config.diskFreeMinMb) return null;
  if (free === null || free >= config.diskFreeMinMb * 1024 * 1024 || at - watchState.lastActionAt < watchState.gapMs) return null;
  const slept = await sleepBiggestIdle();
  if (!slept) {
    // Load fix 3: nothing awake to stop; computers asleep for days give back their container's own layer (never a volume).
    const pruned = await pruneLongAsleep(config.diskPruneAsleepDays);
    if (pruned.length) { watchState.lastActionAt = at; console.log(`[disk] ${Math.round(free / 1024 / 1024)} MB free on the server: removed the stopped container of ${pruned.length} computer(s) asleep for ${config.diskPruneAsleepDays}+ days (${pruned.map((p) => p.key).join(", ")}); their home volumes and libraries are kept.`); }
    return null;
  }
  watchState.lastActionAt = at;
  const loc = users.localeOf(slept.userId);
  const freeMb = Math.round(free / 1024 / 1024);
  console.log(`[disk] ${freeMb} MB free on the server: computer ${slept.key} put to sleep (${Math.round(slept.bytes / 1e6)} MB written on its own disk).`);
  const botId = isSharedMachine(slept.key) ? membersOf(slept.key)[0] : machineMembers(slept.key)[0] ?? slept.key;
  const bot = botId ? bots.byId(botId) : null;
  if (bot) rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "The server's disk is almost full ({mb} MB left): I put my computer to sleep so it stops filling it. Everything on it is kept. Free some space (or ask the server's owner to), then I can go on.", { mb: freeMb }) });
  return { key: slept.key, bytes: slept.bytes };
}

let timer: NodeJS.Timeout | null = null;
export function startDiskWatchdog() {
  if (timer) return;
  timer = setInterval(() => { void diskCheck().catch((err) => console.error("[disk watchdog]", err)); }, watchState.everyMs);
  timer.unref();
}
