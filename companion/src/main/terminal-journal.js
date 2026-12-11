// @ts-check
'use strict';
const { randomUUID } = require('node:crypto');
const TTL = 15 * 60_000;
const LIMIT = 20;
const TAIL = 32 * 1024;

/** @typedef {{ botId: string, out: string, err: string, truncated: boolean, done: boolean, exitCode: number|null, startedAt: number, endedAt: number }} Job */
/** Bounded, process-local recovery journal. Never starts or resumes a command. */
class TerminalJournal {
  constructor(now = Date.now) {
    this.now = now;
    /** @type {Map<string, { owner: string, expires: number, result: { running: boolean, exitCode: number|null, stdout: string, stderr: string, truncated: boolean, durationMs: number, interrupted: boolean, archived: boolean } }>} */
    this.entries = new Map();
  }
  id() { return 'j-' + randomUUID(); }
  prune() {
    const now = this.now();
    for (const [id, row] of this.entries) if (row.expires <= now) this.entries.delete(id);
    while (this.entries.size > LIMIT) {
      const first = this.entries.keys().next().value;
      if (first === undefined) break;
      this.entries.delete(first);
    }
  }
  /** @param {string} id @param {Job} job */
  save(id, job) {
    const now = this.now();
    this.entries.set(id, { owner: job.botId, expires: now + TTL, result: {
      running: false, exitCode: job.done ? job.exitCode : null,
      stdout: job.out.slice(-TAIL), stderr: job.err.slice(-TAIL),
      truncated: job.truncated || job.out.length > TAIL || job.err.length > TAIL,
      durationMs: Math.max(0, (job.done ? job.endedAt : now) - job.startedAt),
      interrupted: !job.done, archived: true,
    } });
    this.prune();
  }
  /** @param {string} id @param {string} botId */
  read(id, botId) {
    this.prune();
    const row = this.entries.get(id);
    return row?.owner === botId ? { ...row.result } : null;
  }
  clear() { this.entries.clear(); }
}
module.exports = { TerminalJournal };
