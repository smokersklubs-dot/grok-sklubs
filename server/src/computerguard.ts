import { statfsSync } from "node:fs";
import { config } from "./config.js";

/**
 * Load fix 3 (docs/CAPACITE.md, problème 3): bot computers are never made blindly.
 *  - Before a NEW computer is made (a container and its home volume, ~150-250 MB), the free space of the server's data
 *    disk is read; under COMPUTER_DISK_MIN_MB (3 GB by default) the computer is not made: ComputerDiskFullError, which
 *    the chat turns into a card with Continue (agent/computerblock.ts). A computer that only sleeps, or whose home volume
 *    already exists, takes no new room to start but writes as soon as it is on: it is refused under DISK_FREE_MIN_MB,
 *    the point where the disk watchdog (diskwatch.ts) turns computers off.
 *  - Page checks that have to start a sleeping computer go through a small queue (PAGE_CHECK_CONCURRENCY at a time).
 */

/** Free bytes on the disk of `dir`: blocks available to unprivileged users × block size (fs.statfsSync, https://nodejs.org/api/fs.html#fsstatfssyncpath-options). */
export function freeBytesOf(dir: string): number | null {
  try { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

let probe: () => number | null = () => freeBytesOf(config.dataDir);
/** Tests: the free space the guard sees (null: back to the real disk). */
export const setDiskProbe = (fn: (() => number | null) | null) => { probe = fn ?? (() => freeBytesOf(config.dataDir)); };

export class ComputerDiskFullError extends Error {
  constructor(readonly freeMb: number, readonly minMb: number, existing = false) {
    super(`The server's disk is almost full (${freeMb} MB free; a ${existing ? "" : "new "}computer needs at least ${minMb} MB free), so ${existing ? "the computer was not started" : "no new computer was made and nothing was started"}. Free some space on the server, then continue.`);
    this.name = "ComputerDiskFullError";
  }
}

function assertRoom(minMb: number, existing: boolean): void {
  if (!minMb) return;
  const free = probe();
  if (free === null) return; // unreadable: not this guard's business (the disk watchdog says it)
  const mb = Math.floor(free / 1048576);
  if (mb < minMb) throw new ComputerDiskFullError(mb, minMb, existing);
}
/** Throws ComputerDiskFullError when a new computer would leave the disk under COMPUTER_DISK_MIN_MB (0: never). */
export const assertDiskRoomForComputer = () => assertRoom(config.computerDiskMinMb, false);
/** The same for a computer that exists already, under DISK_FREE_MIN_MB (0: never). */
export const assertDiskRoomToWake = () => assertRoom(config.diskFreeMinMb, true);

/** A small first-come queue: at most `max()` jobs at once; `waiting` says how many are queued. */
export function limiter(max: () => number) {
  let running = 0;
  const queue: (() => void)[] = [];
  const next = () => { while (running < max() && queue.length) { running++; queue.shift()!(); } };
  return {
    get waiting() { return queue.length; },
    get running() { return running; },
    async run<T>(job: () => Promise<T>): Promise<T> {
      await new Promise<void>((go) => { queue.push(go); next(); });
      try { return await job(); } finally { running--; next(); }
    },
  };
}

/** The page checks that start a sleeping computer (pagecheck.ts). */
export const pageCheckQueue = limiter(() => config.pageCheckConcurrency);
/** More page checks waiting than this: the next one is done on the page's code only (no picture), instead of waiting. */
export const PAGE_CHECK_MAX_WAITING = 20;
