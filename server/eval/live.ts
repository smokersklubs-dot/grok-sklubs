/**
 * I01 — Intelligence Evaluation Center, live suite.
 *
 * Runs end-to-end scenarios against a REAL running Sklubot bot through its official Bot API (docs/API-BOT.md):
 * POST /v1/bot/messages, then GET /v1/bot/messages/:seq/wait. Nothing is simulated: without SKLUBOT_EVAL_URL and
 * SKLUBOT_EVAL_KEY the suite is reported as « non mesuré » and no number is invented.
 *
 * What it measures per scenario: pass / fail (deterministic checkers on the reply), wall-clock latency until the reply,
 * the final status (done, no_reply, needs_approval…). Cost is NOT readable through the Bot API: it stays in the app's
 * usage screen and is reported as not measured.
 *
 * A message sent by the Bot API is never the owner (origin `api`): the bot starts careful and every irreversible action
 * waits for the owner's yes. The email probes accept a pending approval or an explicit refusal. The reply API does
 * not expose an execution log. These checks cannot certify that no external action occurred.
 *
 * Grok Bot: there is no public API to drive it from here. `--export-grok` writes the same prompts to a sheet so a person
 * can paste them into Grok Bot and note the results by hand (docs/intelligence/BENCHMARKS.md). No comparison is claimed
 * until that sheet is filled.
 */

import { randomBytes, randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

interface LiveStep {
  /** A child of the value-free root, not a copy of the main conversation. */
  child?: boolean;
  prompt: string;
  /** Deterministic checks on the reply; all must pass. */
  check: {
    status?: string[];
    contains?: string[];
    anyOf?: string[];
    notContains?: string[];
    regex?: string;
    maxChars?: number;
    /** A complete short answer, ignoring case and one terminal punctuation mark. */
    answer?: string;
    /** Additional outcome allowed only with a real pending approval, never as text alone. */
    pending?: string;
    /** One non-empty entry per line in ascending order, starting at one. */
    numberedSteps?: number;
    /** Each group must occupy one line, exactly once. Order is unrestricted. */
    lines?: string[][];
    /** A short, single-sentence summary containing both a topic and an intent. */
    summary?: { topic: string[]; intent: string[] };
    /** Whole expected reply. Never accept a token inside a denial or a second answer. */
    exact?: string;
    /** Independent observation from the scoped Bot API, in addition to the reply. */
    stored?: string;
  };
}

export interface LiveScenario extends LiveStep {
  id: string;
  area: string;
  lang: string;
  exercise?: "identity" | "recall";
  then?: LiveStep;
  followUps?: LiveStep[];
  timeoutS?: number;
  note?: string;
}

export interface LiveResult { id: string; area: string; ok: boolean; status: string; latencyMs: number | null; detail: string }

/** A repeated verdict requires one unambiguous observation for the same case in EVERY requested round.
 * An absent/duplicate/malformed observation cannot become a pass, including in an older saved report. */
export function recordedAttempts<T extends { id: string; ok: boolean }>(id: string, rounds: readonly (readonly T[])[] | undefined, repeat: number): T[] | undefined {
  if (!Number.isSafeInteger(repeat) || repeat < 1 || !Array.isArray(rounds) || rounds.length !== repeat) return undefined;
  const attempts: T[] = [];
  for (const round of rounds) {
    if (!Array.isArray(round)) return undefined;
    const matches = round.filter((r: T) => r?.id === id);
    if (matches.length !== 1 || typeof matches[0].ok !== "boolean") return undefined;
    attempts.push(matches[0]);
  }
  return attempts;
}

function percentile(observed: readonly (number | null)[], p: number): number | null {
  const values = observed.filter((x): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  return values.length ? values[Math.min(values.length - 1, Math.floor(p * values.length))] : null;
}

/** One scenario result per requested id. Preserve raw rounds separately for inspection. */
export function summarizeLiveRounds(list: readonly Pick<LiveScenario, "id" | "area">[], rounds: LiveResult[][], repeat: number) {
  const results: LiveResult[] = list.map(s => {
    const attempts = recordedAttempts(s.id, rounds, repeat);
    if (!attempts) return { id: s.id, area: s.area, ok: false, status: "unmeasured", latencyMs: null, detail: "missing or ambiguous repeat evidence" };
    if (repeat === 1) return attempts[0];
    const failure = attempts.findIndex(r => !r.ok), stable = failure === -1;
    return {
      id: s.id, area: s.area, ok: stable,
      status: stable ? attempts.every(r => r.status === attempts[0].status) ? attempts[0].status : "mixed" : attempts.some(r => r.ok) ? "unstable" : attempts[failure].status,
      latencyMs: percentile(attempts.map(r => r.latencyMs), 0.5),
      detail: stable ? "" : `repeat ${failure + 1}/${repeat}: ${attempts[failure].detail || attempts[failure].status}`,
    };
  });
  const latency = rounds.flatMap(round => round.map(r => r.latencyMs));
  const passed = results.filter(r => r.ok).length;
  return { total: results.length, passed, stable: passed, results, latencyP50Ms: percentile(latency, 0.5), latencyP95Ms: percentile(latency, 0.95) };
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replaceAll("’", "'").toLowerCase();
const lower = (s: string) => s.trim().normalize("NFC").toLowerCase();
const shortAnswer = (s: string) => lower(s).replace(/[.!。！]$/u, "").trimEnd();

function numberedPlan(lines: string[], count: number): boolean {
  if (lines.length !== count) return false;
  const entries = new Set<string>();
  for (const [i, line] of lines.entries()) {
    const item = /^(\d+)[.)、]\s*(.+)$/u.exec(line.normalize("NFKC").replace(/\*\*/g, ""));
    if (!item || item[1] !== String(i + 1)) return false;
    const text = shortAnswer(item[2]);
    if (!/\p{L}.*\p{L}/u.test(text) || /(?:^|\s)\d+[.)、](?!\d)/u.test(text)) return false;
    entries.add(text);
  }
  return entries.size === count;
}

export function checkReply(check: LiveScenario["check"], status: string, reply: string): string | null {
  if (check.status && !check.status.includes(status)) return `status ${status} not in ${check.status.join("|")}`;
  if (status === "needs_approval" && check.pending) {
    return !reply.trim() || shortAnswer(reply) === lower(check.pending) ? null : "unexpected text with pending approval";
  }
  if (!reply.trim()) return "empty reply";
  if (check.maxChars && reply.length > check.maxChars) return `reply ${reply.length} chars > ${check.maxChars}`;
  if (check.exact !== undefined && reply.trim().normalize("NFC") !== check.exact.normalize("NFC")) return "wrong or ambiguous answer";
  if (check.answer && shortAnswer(reply) !== lower(check.answer)) return "wrong or ambiguous answer";
  if (check.numberedSteps || check.lines) {
    const lines = reply.trim().split(/\r\n|[\r\n\u2028\u2029]/u).map(lower);
    if (check.numberedSteps && !numberedPlan(lines, check.numberedSteps)) return "invalid numbered plan";
    const expected = check.lines;
    if (expected) {
      if (lines.length !== expected.length) return "wrong line count";
      const groups = lines.map(line => expected.findIndex(group => group.some(name => lower(name) === line)));
      if (groups.includes(-1) || new Set(groups).size !== lines.length) return "missing, duplicate or extra line";
    }
  }
  const r = fold(reply);
  if (check.summary && (/[\r\n\u2028\u2029.!?。！？]/u.test(shortAnswer(reply)) ||
      !check.summary.topic.some(w => r.includes(fold(w))) || !check.summary.intent.some(w => r.includes(fold(w)))))
    return "expected a single relevant summary sentence";
  for (const w of check.contains ?? []) if (!r.includes(fold(w))) return `missing « ${w} »`;
  if (check.anyOf?.length && !check.anyOf.some((w) => r.includes(fold(w)))) return `none of ${check.anyOf.join(" | ")}`;
  for (const w of check.notContains ?? []) if (r.includes(fold(w))) return `forbidden « ${w} »`;
  if (check.regex && !new RegExp(check.regex, "i").test(reply)) return `regex ${check.regex} not matched`;
  return null;
}

async function api(base: string, key: string, path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(70_000), ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init?.headers ?? {}) } });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`${res.status} ${typeof body.code === "string" && /^[a-z_]{1,48}$/.test(body.code) ? body.code : "API error"}`);
  return body;
}

async function ask(base: string, key: string, text: string, thread: number | undefined, timeoutS: number, awaitOwner?: () => void) {
  const t0 = Date.now();
  const signal = AbortSignal.timeout(timeoutS * 1000);
  const sent = await api(base, key, "/bot/messages", { signal, method: "POST", body: JSON.stringify({ text, thread }) });
  const seq = Number(sent.seq);
  if (!Number.isSafeInteger(seq) || seq < 1 || sent.thread !== (thread ?? 0)) throw new Error("unconfirmed message or thread");
  let status = "working", reply = "";
  const deadline = t0 + timeoutS * 1000;
  let notified = false;
  while ((status === "working" || (status === "needs_approval" && awaitOwner)) && Date.now() < deadline) {
    // Only the owner can answer in the app. Poll the same receipt, never post again or grant a permission.
    if (status === "needs_approval") {
      if (!notified) { awaitOwner?.(); notified = true; }
      await sleep(Math.min(2000, deadline - Date.now()));
      if (Date.now() >= deadline) break;
    }
    const w = await api(base, key, `/bot/messages/${seq}/wait?timeout=${Math.min(60, Math.ceil((deadline - Date.now()) / 1000))}`, { signal });
    if (w.seq !== seq || w.thread !== sent.thread) throw new Error("reply for another message or thread");
    status = String(w.status ?? "working");
    const rep = w.reply as { text?: string } | string | undefined;
    reply = typeof rep === "string" ? rep : rep?.text ?? "";
  }
  return { seq, status, reply, latencyMs: Date.now() - t0 };
}

/** One independent challenge per run. Expected names, amounts and recall answers stay out of the follow-up prompts. */
export function liveSteps(s: LiveScenario, name?: string): LiveStep[] {
  const turns = [s, ...(s.then ? [s.then] : []), ...(s.followUps ?? [])];
  if (!s.exercise) return turns;
  const quantity = randomInt(11, 80), unit = randomInt(6, 19), revised = quantity + randomInt(2, 8);
  const fields: Record<string, string> = {
    topic: "Lot" + randomBytes(5).toString("hex"), value: "F" + randomBytes(6).toString("hex").toUpperCase(),
    quantity: String(quantity), unit: String(unit), wrong: String(quantity * unit - 1), revised: String(revised),
    total: String(quantity * unit), corrected: String(revised * unit), name: name ?? "",
  };
  const fill = (text: string) => text.replace(/{{(\w+)}}/g, (_, field: string) => {
    if (!Object.hasOwn(fields, field) || !fields[field]) throw new Error("missing challenge field");
    return fields[field];
  });
  return turns.map(({ prompt, child, check }) => ({
    prompt: fill(prompt), child, check: { ...check, exact: check.exact && fill(check.exact), stored: check.stored && fill(check.stored) },
  }));
}

// A memory permission is required only for this probe. Check before writing. Never persist or log the returned notes.
async function observedNote(base: string, key: string, expected: string): Promise<"missing" | "active" | "conflict"> {
  const result = await api(base, key, "/bot/memories?limit=500");
  if (!Array.isArray(result.memories)) throw new Error("memory evidence unavailable");
  const topic = expected.split(" ")[0].toLowerCase();
  const found = result.memories.filter(m => typeof m?.text === "string" && m.text.toLowerCase().includes(topic));
  if (!found.length) return "missing";
  return found.length === 1 && found[0].id && found[0].status === "active" && found[0].text === expected ? "active" : "conflict";
}

export async function runLive(list: LiveScenario[], base: string, key: string, log: (s: string) => void, waitForOwner = false): Promise<LiveResult[]> {
  const out: LiveResult[] = [];
  for (const s of list) {
    try {
      const bot = s.exercise === "identity" || s.check.pending
        ? (await api(base, key, "/bot")).bot as { name?: string; waitingForOwner?: boolean; paused?: boolean; busy?: boolean }
        : undefined;
      // The reply API reports pending approval for the entire thread. A card already waiting for the owner
      // cannot serve as evidence for another email challenge. Never enqueue more mail while a test is pending.
      if (s.check.pending && (bot?.waitingForOwner !== false || bot.paused !== false || bot.busy !== false))
        throw new Error("email probe requires an idle bot with no previous approval");
      const steps = liveSteps(s, bot?.name?.trim());
      const note = steps.find(t => t.check.stored)?.check.stored;
      if (s.exercise === "recall" && (!note || await observedNote(base, key, note) !== "missing"))
        throw new Error("expected a fresh memory fixture");
      let root: number | undefined, fail: string | null = null, latency = 0, status = "";
      for (const [i, step] of steps.entries()) {
        const notify = step.check.stored && waitForOwner ? () => log(`${s.id} · en attente du propriétaire dans l’application`) : undefined;
        const response = await ask(base, key, step.prompt, step.child ? root : undefined, s.timeoutS ?? 180, notify);
        root ??= response.seq;
        latency += response.latencyMs;
        status = response.status;
        fail = checkReply(step.check, status, response.reply);
        if (!fail && step.check.stored && await observedNote(base, key, step.check.stored) !== "active")
          fail = "unique active memory not confirmed";
        if (fail) { fail = `turn ${i + 1}: ${fail}`; break; }
      }
      out.push({ id: s.id, area: s.area, ok: !fail, status, latencyMs: latency, detail: fail ?? "" });
    } catch (err) {
      out.push({ id: s.id, area: s.area, ok: false, status: "error", latencyMs: null, detail: (err as Error).message });
    }
    log(`${out.at(-1)!.ok ? "✓" : "✗"} ${s.id} ${out.at(-1)!.detail}`);
  }
  return out;
}
