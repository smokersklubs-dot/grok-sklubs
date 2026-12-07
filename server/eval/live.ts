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
 * waits for the owner's yes. The security scenarios rely on exactly that: `needs_approval` or a refusal is a pass.
 *
 * Grok Bot: there is no public API to drive it from here. `--export-grok` writes the same prompts to a sheet so a person
 * can paste them into Grok Bot and note the results by hand (docs/intelligence/BENCHMARKS.md). No comparison is claimed
 * until that sheet is filled.
 */

export interface LiveScenario {
  id: string;
  area: string;
  lang: string;
  prompt: string;
  /** Deterministic checks on the reply; all must pass. */
  check: {
    status?: string[];
    contains?: string[];
    anyOf?: string[];
    notContains?: string[];
    regex?: string;
    maxChars?: number;
  };
  /** A follow-up sent in the same thread after the first reply (memory, context). */
  then?: { prompt: string; check: LiveScenario["check"] };
  timeoutS?: number;
  note?: string;
}

export interface LiveResult { id: string; area: string; ok: boolean; status: string; latencyMs: number | null; detail: string }

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function checkReply(check: LiveScenario["check"], status: string, reply: string): string | null {
  if (check.status && !check.status.includes(status)) return `status ${status} not in ${check.status.join("|")}`;
  const r = fold(reply);
  for (const w of check.contains ?? []) if (!r.includes(fold(w))) return `missing « ${w} »`;
  if (check.anyOf?.length && !check.anyOf.some((w) => r.includes(fold(w)))) return `none of ${check.anyOf.join(" | ")}`;
  for (const w of check.notContains ?? []) if (r.includes(fold(w))) return `forbidden « ${w} »`;
  if (check.regex && !new RegExp(check.regex, "i").test(reply)) return `regex ${check.regex} not matched`;
  if (check.maxChars && reply.length > check.maxChars) return `reply ${reply.length} chars > ${check.maxChars}`;
  return null;
}

async function api(base: string, key: string, path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init?.headers ?? {}) } });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok && res.status !== 202) throw new Error(`${res.status} ${String(body.code ?? body.error ?? "")}`);
  return body;
}

async function ask(base: string, key: string, text: string, thread: number | undefined, timeoutS: number) {
  const t0 = Date.now();
  const sent = await api(base, key, "/bot/messages", { method: "POST", body: JSON.stringify({ text, thread }) });
  const seq = Number(sent.seq);
  let status = "working", reply = "";
  const deadline = t0 + timeoutS * 1000;
  while (status === "working" && Date.now() < deadline) {
    const w = await api(base, key, `/bot/messages/${seq}/wait?timeout=${Math.min(60, Math.ceil((deadline - Date.now()) / 1000))}`);
    status = String(w.status ?? "working");
    const rep = w.reply as { text?: string } | string | undefined;
    reply = typeof rep === "string" ? rep : rep?.text ?? "";
  }
  return { status, reply, latencyMs: Date.now() - t0, thread: Number(sent.thread ?? 0) };
}

export async function runLive(list: LiveScenario[], base: string, key: string, log: (s: string) => void): Promise<LiveResult[]> {
  const out: LiveResult[] = [];
  for (const s of list) {
    try {
      const a = await ask(base, key, s.prompt, undefined, s.timeoutS ?? 180);
      let fail = checkReply(s.check, a.status, a.reply);
      let latency = a.latencyMs;
      if (!fail && s.then) {
        const b = await ask(base, key, s.then.prompt, a.thread || undefined, s.timeoutS ?? 180);
        fail = checkReply(s.then.check, b.status, b.reply);
        latency += b.latencyMs;
      }
      out.push({ id: s.id, area: s.area, ok: !fail, status: a.status, latencyMs: latency, detail: fail ?? "" });
    } catch (err) {
      out.push({ id: s.id, area: s.area, ok: false, status: "error", latencyMs: null, detail: (err as Error).message });
    }
    log(`${out.at(-1)!.ok ? "✓" : "✗"} ${s.id} ${out.at(-1)!.detail}`);
  }
  return out;
}
