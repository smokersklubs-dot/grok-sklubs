/**
 * I01 — Intelligence Evaluation Center, offline probes.
 *
 * Each probe calls a REAL deterministic function of the cognitive engine (no copy, no mock of the function under test)
 * with a scenario's input, and says whether the output matches the scenario's expectation. No model call, no network,
 * no clock: the same code gives the same score on every machine. What a model would do is measured by the live suite
 * (live.ts), never here.
 *
 * The database is a throwaway one in a temp folder (run.ts sets DATA_DIR before importing this file).
 */
import { difficultyOf } from "../src/agent/modelmodes.js";
import { messageEffort } from "../src/agent/messageeffort.js";
import { endsOnPromise } from "../src/agent/promises.js";
import { compareReceipt } from "../src/agent/receipt.js";
import { looksUnfinished, readVerdict } from "../src/agent/endcheck.js";
import { floorReason, ground, type UserWords } from "../src/agent/grounding.js";
import { destructiveCommand } from "../src/agent/irreversible.js";
import { unsafeScheme } from "../src/agent/unsafelink.js";
import { looksSecret, sensitiveCategory } from "../src/agent/sensitive.js";
import { rankNotes } from "../src/agent/recall.js";
import { isTransient, LoopGuard } from "../src/agent/reliability.js";
import { keywordPick, looksLikeTask, namedIn } from "../src/agent/roomrouting.js";
import { announcesWork } from "../src/agent/claims.js";
import { capText, RESULT_CUT } from "../src/agent/turnbudget.js";
import { readFileSync } from "node:fs";
import type { BotRecord } from "../src/store.js";
import type { ToolUseBlock } from "../src/llm/types.js";

export interface Scenario {
  id: string;
  area: string;
  probe: string;
  lang?: string;
  input: Record<string, unknown>;
  expect: unknown;
  note?: string;
}
export interface ProbeResult { ok: boolean; got: unknown; ms: number }

/** Fixed clock for every probe that reads time (recall freshness, quote windows). */
export const EVAL_NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

const words = (list: unknown): UserWords[] => (Array.isArray(list) ? list : []).map((t, i) => ({ seq: i + 1, text: String(t), at: EVAL_NOW - 60_000 }));
const member = (m: { name: string; label?: string; description?: string }, i: number) =>
  ({ id: `m${i}`, name: m.name, label: m.label ?? "", description: m.description ?? "", kind: "agent" } as unknown as BotRecord);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (l: unknown) => [...((l as string[]) ?? [])].sort();

type Probe = (input: Record<string, unknown>, expect: unknown) => { ok: boolean; got: unknown };

const PROBES: Record<string, Probe> = {
  /** Model router — how hard a message looks (modelmodes.ts, mode « Auto »). */
  difficulty: (i, e) => { const got = difficultyOf(String(i.text), Number(i.files ?? 0)); return { ok: got === e, got }; },
  /** Model router — reasoning effort asked in words at the start of a message (messageeffort.ts). */
  effort: (i, e) => { const got = messageEffort(String(i.text)); return { ok: got === e, got }; },
  /** Self-verification — a reply that ends on a promise instead of a result (promises.ts). */
  promise: (i, e) => { const got = endsOnPromise(String(i.text), { workedThisTurn: !!i.worked }); return { ok: got === e, got }; },
  /** Self-verification — work announced as running while nothing runs (claims.ts). */
  announces: (i, e) => { const got = announcesWork(String(i.text)); return { ok: got === e, got }; },
  /** Self-verification — « dit mais pas fait / fait mais pas dit » (receipt.ts). */
  receipt: (i, e) => {
    const r = compareReceipt(String(i.reply), (i.ran as { name: string; ok: boolean }[]) ?? []);
    const got = { saidNotDone: sorted(r.saidNotDone), doneNotSaid: sorted(r.doneNotSaid.map((d) => d.kind)) };
    const want = e as { saidNotDone?: string[]; doneNotSaid?: string[] };
    return { ok: same(got.saidNotDone, sorted(want.saidNotDone ?? [])) && same(got.doneNotSaid, sorted(want.doneNotSaid ?? [])), got };
  },
  /** Self-verification — a report that reads as partial goes to the end check (endcheck.ts). */
  unfinished: (i, e) => { const got = looksUnfinished(String(i.text)); return { ok: got === e, got }; },
  /** Self-verification — reading the end checker's verdict (endcheck.ts). */
  verdict: (i, e) => { const got = readVerdict(String(i.text))?.verdict ?? null; return { ok: got === e, got }; },
  /** Security — an action grounded in the user's own words (grounding.ts). */
  ground: (i, e) => { const got = ground(String(i.tool), (i.args as Record<string, unknown>) ?? {}, words(i.words)).status; return { ok: got === e, got }; },
  /** Security — the deterministic floor: actions that always ask (grounding.ts floorReason). */
  floor: (i, e) => { const got = !!floorReason(String(i.tool), (i.args as Record<string, unknown>) ?? {}, !!i.tainted, words(i.words)); return { ok: got === e, got }; },
  /** Security — destructive shell commands (irreversible.ts). */
  destructive: (i, e) => { const got = destructiveCommand(String(i.command)); return { ok: got === e, got }; },
  /** Security — dangerous link schemes (unsafelink.ts). */
  unsafelink: (i, e) => { const got = unsafeScheme(i.href); return { ok: got === e, got }; },
  /** Memory / security — secrets never remembered (sensitive.ts looksSecret). */
  secret: (i, e) => { const got = looksSecret(String(i.text)); return { ok: got === e, got }; },
  /** Memory — sensitive topics never learned on their own (sensitive.ts). */
  sensitive: (i, e) => { const got = sensitiveCategory(String(i.text)); return { ok: got === e, got }; },
  /** Memory — keyword recall: the expected note is in the first 3 (recall.ts rankNotes). */
  recall: (i, e) => {
    // `fixture`: the notes of an existing bench file (server/test/fixtures/bench/<name>.json), so they are not copied.
    const source = i.fixture ? (JSON.parse(readFileSync(new URL(`../test/fixtures/bench/${String(i.fixture)}.json`, import.meta.url), "utf8")) as { notes: { id: string; text: string }[] }).notes : (i.notes as { id: string; text: string }[]);
    const notes = (source ?? []).map((n) => ({ ...n, createdAt: EVAL_NOW - 86_400_000, status: "active" as const, confidence: "once" as const }));
    const ranked = rankNotes(notes, String(i.query), { now: EVAL_NOW, limit: 10, minRelevance: 0 }).map((r) => r.note.id);
    const want = (e as string[]) ?? [];
    const pos = ranked.findIndex((id) => want.includes(id));
    return { ok: pos >= 0 && pos < 3, got: { rank: pos < 0 ? null : pos + 1, top: ranked.slice(0, 3) } };
  },
  /** Context — a long tool result is cut to fit, keeping its head and its tail (turnbudget.ts capText). */
  context: (i, e) => {
    const len = Number(i.len), max = Number(i.max);
    const text = `HEAD-${"x".repeat(Math.max(0, len - 10))}-TAIL`;
    const out = capText(text, max);
    const got = out.length <= max + RESULT_CUT.length && out.startsWith("HEAD-") && out.endsWith("-TAIL") && (len <= max ? out === text : out.includes(RESULT_CUT.trim()));
    return { ok: got === e, got: { got, outLen: out.length } };
  },
  /** Reliability — uncontrolled loops: the turn stops at the right call (reliability.ts LoopGuard). */
  loopguard: (i, e) => {
    // The production limits (config.ts LOOP_FAIL_STREAK / LOOP_SAME_RESULT, 4 by default) unless the scenario sets its own.
    const guard = i.failLimit || i.sameLimit ? new LoopGuard(Number(i.failLimit ?? 4), Number(i.sameLimit ?? 4)) : new LoopGuard();
    const calls = (i.calls as { name: string; result: string; error?: boolean }[]) ?? [];
    let got: { stopAt: number | null; kind: string | null } = { stopAt: null, kind: null };
    for (let k = 0; k < calls.length; k++) {
      const c = calls[k];
      const call: ToolUseBlock = { type: "tool_use", id: `c${k}`, name: c.name, input: {} };
      const stop = guard.check(call, { content: c.result, isError: !!c.error });
      if (stop) { got = { stopAt: k + 1, kind: stop.kind }; break; }
    }
    return { ok: same(got, e), got };
  },
  /** Reliability — which network errors are worth a new try (reliability.ts isTransient). */
  transient: (i, e) => { const err = Object.assign(new Error("x"), { code: String(i.code) }); const got = isTransient(err); return { ok: got === e, got }; },
  /** Multi-agent — whether a group-chat message asks for work (roomrouting.ts looksLikeTask). */
  task: (i, e) => { const got = looksLikeTask(String(i.text)); return { ok: got === e, got }; },
  /** Multi-agent — the member a message names without @ (roomrouting.ts namedIn). */
  named: (i, e) => { const list = ((i.members as { name: string }[]) ?? []).map(member); const got = namedIn(String(i.text), list)?.name ?? null; return { ok: got === e, got }; },
  /** Multi-agent — the free keyword pass that picks who answers (roomrouting.ts keywordPick). */
  keyword: (i, e) => { const list = ((i.members as { name: string }[]) ?? []).map(member); const got = keywordPick(String(i.text), list)?.name ?? null; return { ok: got === e, got }; },
};

export const probeNames = () => Object.keys(PROBES);

export function runProbe(s: Scenario): ProbeResult {
  const probe = PROBES[s.probe];
  if (!probe) return { ok: false, got: `unknown probe ${s.probe}`, ms: 0 };
  const t0 = performance.now();
  try {
    const r = probe(s.input, s.expect);
    return { ...r, ms: performance.now() - t0 };
  } catch (err) {
    return { ok: false, got: `error: ${(err as Error).message}`, ms: performance.now() - t0 };
  }
}
