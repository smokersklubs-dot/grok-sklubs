import type { Context, Hono } from "hono";
import { emit } from "./bus.js";
import { computerKind, runShell, shellAvailable } from "./computer.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { routines, runs, type RoutineRecord } from "./routines.js";
import { hasTimedStateCondition } from "./routinestate.js";
import { audit, bots, now, users, type UserRecord } from "./store.js";

/**
 * Routines économes — a pre-check that runs before a scheduled routine wakes the model (docs/ROUTINES-ECONOMES.md).
 * When it says there is nothing to do, the run is recorded as « Sautée : rien à faire » in the routine's history, with
 * no model call (zero tokens), and the routine's counters add one skipped run and the tokens a run usually spends.
 *
 *   kind "none"    no pre-check (the default: every existing routine behaves as before).
 *   kind "new"     « seulement s'il y a du nouveau », no code: a routine that reads mail accounts or web pages
 *                  (its inputs) runs when what they show changed; any other routine runs when its bot received something
 *                  (an email in its own mailbox, a message from outside: a channel, a member, a webhook) since its last
 *                  real run. Its first run, and the run after a failure, always happen. A recognized condition over
 *                  time is evaluated by stateGate independently of this input-only check (time can pass without new inputs).
 *   kind "script"  a short shell script the owner writes, run on the BOT'S OWN COMPUTER only (a Linux computer per bot;
 *                  never on this server: on a server without one it is not offered and the run simply happens), with a
 *                  time limit (30 s by default, 120 s at most). Convention: if the last non-empty line of its output is
 *                  `sklubot: rien` (or `sklubot: skip`, `sklubot: nothing`), the run is skipped. Anything else — another
 *                  last line, an exit code other than 0, a time-out, a computer that does not answer — and the run
 *                  happens. Its output is outside data: it goes to the run labelled as such (the turn treats it as
 *                  untrusted content, never as instructions), clipped to 4 000 characters.
 *
 * Only for scheduled runs: « Lancer maintenant » is a person's own request and always runs. Only the owner sets a
 * pre-check (these routes); the bot has no tool for it, so no outside text can make it write a script.
 *
 *   GET  /routines/:id/precheck        → { kind, script, timeoutSec, skipped, savedTokens, lastAt, lastResult, scriptAvailable }
 *   PUT  /routines/:id/precheck        { kind, script?, timeoutSec? } → same
 *   POST /routines/:id/precheck/try    → { skip, why, output? }   (runs the check now; records nothing, wakes no one)
 */
q.run(`CREATE TABLE IF NOT EXISTS routine_prechecks (
  routine_id TEXT PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'none', script TEXT NOT NULL DEFAULT '',
  timeout_sec INTEGER NOT NULL DEFAULT 30, skipped INTEGER NOT NULL DEFAULT 0, saved_tokens INTEGER NOT NULL DEFAULT 0,
  last_hash TEXT, last_at INTEGER, last_result TEXT NOT NULL DEFAULT '')`);

export type PrecheckKind = "none" | "new" | "script";
export interface Precheck { kind: PrecheckKind; script: string; timeoutSec: number; skipped: number; savedTokens: number; lastAt: number | null; lastResult: string }
export const SCRIPT_MAX = 4000;
export const TIMEOUT_DEFAULT = 30;
export const TIMEOUT_MAX = 120;
const OUTPUT_MAX = 4000;
/** The last line that skips the run (case and spaces do not matter). */
export const SKIP_LINE = /^sklubot\s*:\s*(rien|skip|nothing)\s*\.?$/i;

/** Whether a script pre-check can run here: only on a Linux computer per bot, with commands allowed. */
export const scriptAvailable = () => computerKind() === "linux" && shellAvailable();

type Row = { kind: string; script: string; timeout_sec: number; skipped: number; saved_tokens: number; last_hash: string | null; last_at: number | null; last_result: string };
const rowOf = (routineId: string) => q.get<Row>("SELECT * FROM routine_prechecks WHERE routine_id = ?", routineId);

export function precheckOf(routineId: string): Precheck {
  const r = rowOf(routineId);
  const kind: PrecheckKind = r?.kind === "new" || r?.kind === "script" ? r.kind : "none";
  return { kind, script: r?.script ?? "", timeoutSec: r?.timeout_sec ?? TIMEOUT_DEFAULT, skipped: r?.skipped ?? 0, savedTokens: r?.saved_tokens ?? 0, lastAt: r?.last_at ?? null, lastResult: r?.last_result ?? "" };
}

const ensureRow = (routineId: string) => q.run("INSERT OR IGNORE INTO routine_prechecks (routine_id) VALUES (?)", routineId);

export function setPrecheck(routineId: string, patch: { kind: PrecheckKind; script?: string; timeoutSec?: number }): Precheck {
  const cur = precheckOf(routineId);
  ensureRow(routineId);
  const script = typeof patch.script === "string" ? patch.script.replace(/\r\n?/g, "\n").trim().slice(0, SCRIPT_MAX) : cur.script;
  const timeout = Number.isFinite(patch.timeoutSec) ? Math.min(TIMEOUT_MAX, Math.max(1, Math.round(Number(patch.timeoutSec)))) : cur.timeoutSec;
  // A new kind forgets what "new" last saw, so its next run happens.
  q.run("UPDATE routine_prechecks SET kind = ?, script = ?, timeout_sec = ?, last_hash = CASE WHEN kind = ? THEN last_hash ELSE NULL END WHERE routine_id = ?", patch.kind, script, timeout, patch.kind, routineId);
  return precheckOf(routineId);
}

/**
 * How many tokens a run of this routine usually spends: the model usage of its bot while each of its last (at most 5)
 * finished runs was under way, averaged. 0 when it cannot be measured (no finished run yet).
 */
export function usualTokens(r: Pick<RoutineRecord, "id" | "botId">): number {
  const done = q.all<{ at: number; ended_at: number }>(
    "SELECT x.at, e.ended_at FROM routine_runs x JOIN routine_run_ends e ON e.run_id = x.id WHERE x.routine_id = ? AND x.status IN ('done', 'quiet') ORDER BY x.at DESC LIMIT 5", r.id);
  if (!done.length) return 0;
  let sum = 0;
  for (const d of done) sum += q.get<{ n: number }>("SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS n FROM usage WHERE bot_id = ? AND at >= ? AND at <= ?", r.botId, d.at, d.ended_at)?.n ?? 0;
  return Math.round(sum / done.length);
}

/** When this routine last really ran (not a skipped run), or null. */
function lastRealRun(r: RoutineRecord): { at: number; status: string } | null {
  return q.get<{ at: number; status: string }>("SELECT at, status FROM routine_runs WHERE routine_id = ? AND status != 'skipped' ORDER BY at DESC, rowid DESC LIMIT 1", r.id) ?? null;
}

/** How many things the bot received since `since`: mail in its own mailbox and chat messages from outside. */
function receivedBy(botId: string, since: number): number {
  const mail = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM inbound_mail WHERE bot_id = ? AND received_at > ? AND status != 'spam'", botId, since)?.n ?? 0;
  const chat = q.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND created_at > ? AND kind = 'message' AND json_extract(body, '$.role') = 'user'
       AND json_extract(body, '$.origin.kind') IN ('email', 'member', 'webhook', 'api')`, botId, since)?.n ?? 0;
  return mail + chat;
}

export interface Verdict { skip: boolean; why: string; output?: string; hash?: string }
type Shell = (botId: string, userId: string, command: string, timeoutSec: number) => Promise<{ code: number | null; output: string; timedOut: boolean }>;
let shell: Shell = (botId, userId, command, timeoutSec) => runShell(botId, userId, command, timeoutSec);
/** Tests only: what runs the script (the real one needs a Linux computer per bot). */
export const setPrecheckShell = (fn: Shell | null) => { shell = fn ?? ((b, u, c, t) => runShell(b, u, c, t)); };
let scriptHere = scriptAvailable;
/** Tests only: whether a script pre-check can run. */
export const setScriptAvailable = (fn: (() => boolean) | null) => { scriptHere = fn ?? scriptAvailable; };

/** Reads a script's result by the convention (last non-empty line). */
export function readScript(res: { code: number | null; output: string; timedOut: boolean }, loc?: string): Verdict {
  const output = res.output.trimEnd();
  const last = output.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
  if (res.timedOut) return { skip: false, why: tr(loc, "the script took too long: the run happens"), output };
  if (res.code !== 0) return { skip: false, why: tr(loc, "the script ended with code {code}: the run happens", { code: String(res.code) }), output };
  if (SKIP_LINE.test(last)) return { skip: true, why: tr(loc, "the script answered “sklubot: rien”") };
  return { skip: false, why: tr(loc, "the script found something to do"), output };
}

/**
 * The pre-check's verdict right now. `fingerprint` reads a routine's inputs (scheduler.ts inputsFingerprint, passed in to
 * keep the scheduler the only one that imports it). Never throws: what cannot be told lets the run happen.
 */
export async function evaluatePrecheck(r: RoutineRecord, fingerprint: (r: RoutineRecord) => Promise<string | null>): Promise<Verdict | null> {
  const p = precheckOf(r.id);
  if (p.kind === "none") return null;
  const bot = bots.byId(r.botId);
  if (!bot) return null;
  const loc = users.localeOf(bot.userId);
  const last = lastRealRun(r);
  if (p.kind === "new") {
    if (hasTimedStateCondition(r.id)) return { skip: false, why: tr(loc, "A time-based condition is checked independently of new inputs: the run happens.") };
    if (r.rawInputs.length) {
      let fp: string | null = null;
      try { fp = await fingerprint(r); } catch { fp = null; }
      if (!fp) return { skip: false, why: tr(loc, "its sources could not be read: the run happens") };
      const before = rowOf(r.id)?.last_hash ?? null;
      if (before === null || !last || last.status === "error") return { skip: false, why: tr(loc, "first run, or the last one failed: the run happens"), hash: fp };
      return fp === before ? { skip: true, why: tr(loc, "nothing new in its sources since the last run") } : { skip: false, why: tr(loc, "something new in its sources"), hash: fp };
    }
    if (!last || last.status === "error") return { skip: false, why: tr(loc, "first run, or the last one failed: the run happens") };
    const n = receivedBy(bot.id, last.at);
    return n ? { skip: false, why: tr(loc, "new messages or emails since the last run: {n}", { n }) } : { skip: true, why: tr(loc, "no new message or email since the last run") };
  }
  if (!p.script) return null;
  if (!scriptHere()) return { skip: false, why: tr(loc, "a script check needs the bot's own computer, which this server does not give: the run happens") };
  try {
    const res = await shell(bot.id, bot.userId, p.script, Math.min(TIMEOUT_MAX, Math.max(1, p.timeoutSec)));
    return readScript(res, loc);
  } catch (err) {
    return { skip: false, why: tr(loc, "the bot's computer did not answer ({why}): the run happens", { why: String((err as Error).message ?? err).slice(0, 120) }) };
  }
}

/**
 * The gate of a scheduled run (scheduler.ts dueRoutine): false → recorded as skipped (« Sautée : rien à faire — … »),
 * counted, no model call; otherwise the run happens, with the script's output when there is one (outside data).
 */
export async function precheckGate(r: RoutineRecord, fingerprint: (r: RoutineRecord) => Promise<string | null>): Promise<{ run: true; output?: string } | { run: false }> {
  let v: Verdict | null = null;
  try { v = await evaluatePrecheck(r, fingerprint); } catch (err) { console.error("[routine precheck]", (err as Error).message); }
  if (!v) return { run: true };
  ensureRow(r.id);
  q.run("UPDATE routine_prechecks SET last_at = ?, last_result = ? WHERE routine_id = ?", now(), v.why.slice(0, 300), r.id);
  if (v.hash) q.run("UPDATE routine_prechecks SET last_hash = ? WHERE routine_id = ?", v.hash, r.id);
  const bot = bots.byId(r.botId);
  if (!v.skip) return { run: true, ...(v.output ? { output: v.output.slice(-OUTPUT_MAX) } : {}) };
  const saved = usualTokens(r);
  q.run("UPDATE routine_prechecks SET skipped = skipped + 1, saved_tokens = saved_tokens + ? WHERE routine_id = ?", saved, r.id);
  runs.skipped(r.id, tr(bot ? users.localeOf(bot.userId) : undefined, "Skipped: nothing to do — {why}", { why: v.why }));
  if (bot) emit(bot.userId, { type: "routines", botId: bot.id });
  return { run: false };
}

type Env = { Variables: { user: UserRecord } };
const view = (routineId: string) => ({ ...precheckOf(routineId), scriptAvailable: scriptHere() });

export function registerPrecheckRoutes(api: Hono<Env>, fingerprint: (r: RoutineRecord) => Promise<string | null>) {
  const own = (c: Context<Env>) => routines.owned(c.get("user").id, c.req.param("id") ?? "") ?? fail(404, tr(c.get("user").locale, "That routine does not exist."));
  api.get("/routines/:id/precheck", (c) => c.json(view(own(c).id)));
  api.put("/routines/:id/precheck", async (c) => {
    const r = own(c);
    const loc = c.get("user").locale;
    const b = await body(c);
    if (b.kind !== "none" && b.kind !== "new" && b.kind !== "script") fail(400, tr(loc, "Unknown pre-check kind."));
    const script = typeof b.script === "string" ? b.script : undefined;
    if (b.kind === "script") {
      if (!scriptHere()) fail(400, tr(loc, "A script check needs a computer per bot (Linux), which this server does not give. Choose “only if there is something new” instead."));
      if (!(script ?? precheckOf(r.id).script).trim()) fail(400, tr(loc, "Write the script to run first."));
      if ((script ?? "").length > SCRIPT_MAX) fail(400, tr(loc, "The script is too long ({n} characters at most).", { n: SCRIPT_MAX }));
    }
    const next = setPrecheck(r.id, { kind: b.kind as PrecheckKind, script, timeoutSec: b.timeoutSec === undefined ? undefined : Number(b.timeoutSec) });
    audit(c.get("user").id, "routine", `${r.name}: pre-check ${next.kind}${next.kind === "script" ? ` (${next.script.length} characters, ${next.timeoutSec}s)` : ""}`, r.botId);
    emit(c.get("user").id, { type: "routines", botId: r.botId });
    return c.json(view(r.id));
  });
  api.post("/routines/:id/precheck/try", async (c) => {
    const r = own(c);
    const v = await evaluatePrecheck(r, fingerprint);
    return c.json(v ? { skip: v.skip, why: v.why, ...(v.output ? { output: v.output.slice(-OUTPUT_MAX) } : {}) } : { skip: false, why: tr(c.get("user").locale, "no pre-check: the run happens") });
  });
}
