import { createHmac, randomBytes } from "node:crypto";
import { findSecrets } from "./shared.js";
import { ProviderError, type Block, type ChatMessage, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/types.js";

/**
 * Magpie audit items 4 and 5 (docs/audits/AUDIT-MAGPIE.md lines 48, 49, 52, 53): one masking step just before EVERY model
 * call (llm/index.ts hands out every provider through withMasking). Our own code, written from the idea only.
 *
 * - What is masked in what leaves for the provider (system prompt, every text, tool result and earlier tool call of the
 *   conversation): the account's vault values (store.ts, exact match), the key / token / password formats of the
 *   pasted-secret check (shared.ts findSecrets, which also carries secretformats.ts), and e-mail addresses when the account
 *   asked for it. Each value becomes a stable placeholder «secret_N» (same value → same placeholder for this account
 *   while the server runs: prompt caches keep working). The real values stay in memory, in this call only.
 * - What comes back: placeholders of THIS call are put back in the text shown to the user (streamed deltas included,
 *   across chunk boundaries) and in tool-call arguments, so the tool gets the real value. The tool then goes through the
 *   approvals exactly as before (nothing here decides anything about tools).
 *   Vault values are the exception: they are masked but never put back — the vault keeps its own way (vault_type, which
 *   asks the owner); a «secret_N» standing for a vault value stays a placeholder.
 * - « Ne jamais masquer » (an allowed value, by its keyed hash) and « Bloquer » (a value or a whole kind: the request is
 *   refused) come from the account's rules (secretmaskstore.ts).
 * - Fail closed: if masking itself fails, nothing is sent; the call fails with a clear error (the turn's failure card).
 */

export type MaskKind = "vault" | "key" | "token" | "password" | "private-key" | "email";
export const MASK_KINDS: MaskKind[] = ["vault", "key", "token", "password", "private-key", "email"];

/** What the account's settings and rules say (secretmaskstore.ts registers the real source). */
export interface MaskPolicy { vault: string[]; emails: boolean; allow: Set<string>; block: Set<string>; blockKinds: Set<MaskKind> }
export interface MaskFound { kind: MaskKind; hash: string; placeholder: string; blocked: boolean }
export interface MaskContext {
  policy(userId: string | null): MaskPolicy;
  /** Called once per call with what was found (never the values). */
  record(userId: string | null, found: MaskFound[]): void;
  /** The error text when a blocked value or kind is found (in the account's language). */
  blockedText(userId: string | null, kinds: MaskKind[]): string;
  failedText(userId: string | null): string;
}

const EMPTY: MaskPolicy = { vault: [], emails: false, allow: new Set(), block: new Set(), blockKinds: new Set() };
let context: MaskContext = {
  policy: () => EMPTY, record: () => {},
  blockedText: (_u, kinds) => `This message was not sent to the model: it contains a secret you chose to block (${kinds.join(", ")}). Nothing left the server.`,
  failedText: () => "The secret-masking step failed, so nothing was sent to the model (fail closed). Try again; if it keeps failing, tell the owner of this server.",
};
export const setMaskContext = (c: MaskContext) => { context = c; };

/** The key of value hashes (never stored as such): set from the server's secret by secretmaskstore.ts. */
let hashKey: Buffer = randomBytes(32);
export const setMaskHashKey = (key: Buffer) => { hashKey = key; };
/** A value's keyed hash, per account: what the rules and the events keep instead of the value. */
export const valueHash = (userId: string | null, value: string) => createHmac("sha256", hashKey).update(`${userId ?? ""}\u0000${value}`).digest("hex").slice(0, 32);

export const PLACEHOLDER_RE = /«secret_(\d{1,6})»/g;
const BARE_RE = /\bsecret_(\d{1,6})\b/g;
const LOOKS_LIKE_PLACEHOLDER = /^«?secret_\d{1,6}»?$/;
/** The longest placeholder a stream may cut in two (« + secret_ + 6 digits + »). */
const MAX_PLACEHOLDER = 16;

/** Stable numbers per account and value, in memory only (a restart starts again at 1). */
const numbers = new Map<string, Map<string, number>>();
const MAX_NUMBERS = 2000;
function numberOf(userId: string | null, value: string): number {
  const key = userId ?? "";
  let m = numbers.get(key);
  if (!m || m.size >= MAX_NUMBERS) { m = new Map(); numbers.set(key, m); }
  let n = m.get(value);
  if (!n) { n = m.size + 1; m.set(value, n); }
  return n;
}

/** Plain e-mail addresses; documentation domains (RFC 2606: example.com/.org/.net, .test, .example, .invalid) are left. */
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24})/g;
const DOC_DOMAIN = /(^|\.)example\.(com|org|net)$|\.(test|example|invalid|localhost)$/i;

/** One call's masking: the placeholders it handed out and what they stand for. */
export class MaskSession {
  /** placeholder number → value, for the values that may be put back (not vault values). */
  readonly restorable = new Map<string, string>();
  readonly found = new Map<string, MaskFound>();
  constructor(readonly userId: string | null, readonly policy: MaskPolicy) {}

  /** The text with every secret replaced by its placeholder. */
  text(s: string): string {
    if (!s || s.length < 4) return s;
    const spans: { start: number; end: number; value: string; kind: MaskKind }[] = [];
    for (const v of this.policy.vault) {
      if (v.length < 4) continue;
      for (let at = s.indexOf(v); at >= 0; at = s.indexOf(v, at + v.length)) spans.push({ start: at, end: at + v.length, value: v, kind: "vault" });
    }
    for (const f of findSecrets(s)) spans.push({ start: f.start, end: f.end, value: f.value, kind: f.kind });
    if (this.policy.emails) for (const m of s.matchAll(EMAIL_RE)) if (!DOC_DOMAIN.test(m[1])) spans.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, value: m[0], kind: "email" });
    if (!spans.length) return s;
    // Vault first, then the longest at each place; no overlaps.
    spans.sort((a, b) => a.start - b.start || (a.kind === "vault" ? -1 : b.kind === "vault" ? 1 : b.end - a.end));
    let out = "", at = 0, lastEnd = -1;
    for (const sp of spans) {
      if (sp.start < lastEnd || LOOKS_LIKE_PLACEHOLDER.test(sp.value)) continue;
      const hash = valueHash(this.userId, sp.value);
      // « Ne jamais masquer »: an allowed value is sent as it is (never for a vault value).
      if (sp.kind !== "vault" && this.policy.allow.has(hash)) continue;
      const n = numberOf(this.userId, sp.value);
      const placeholder = `«secret_${n}»`;
      if (sp.kind !== "vault") this.restorable.set(String(n), sp.value);
      if (!this.found.has(hash)) this.found.set(hash, { kind: sp.kind, hash, placeholder, blocked: this.policy.block.has(hash) || this.policy.blockKinds.has(sp.kind) });
      out += s.slice(at, sp.start) + placeholder;
      at = sp.end; lastEnd = sp.end;
    }
    return out + s.slice(at);
  }

  /** Any JSON-like value with its strings masked (tool-call arguments). */
  deep<T>(v: T): T {
    if (typeof v === "string") return this.text(v) as T;
    if (Array.isArray(v)) return v.map((x) => this.deep(x)) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, this.deep(x)])) as T;
    return v;
  }

  /** Placeholders of this call put back (`bare`: also secret_N without its marks, for tool arguments). */
  restore(s: string, bare = false): string {
    if (!s || !this.restorable.size || !s.includes("secret_")) return s;
    const back = (m: string, n: string) => this.restorable.get(n) ?? m;
    const once = s.replace(PLACEHOLDER_RE, back);
    return bare ? once.replace(BARE_RE, back) : once;
  }
  restoreDeep<T>(v: T): T {
    if (typeof v === "string") return this.restore(v, true) as T;
    if (Array.isArray(v)) return v.map((x) => this.restoreDeep(x)) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, this.restoreDeep(x)])) as T;
    return v;
  }
}

function maskBlock(s: MaskSession, b: Block): Block {
  switch (b.type) {
    case "text": return { ...b, text: s.text(b.text) };
    case "tool_use": return { ...b, input: s.deep(b.input) };
    case "tool_result": return { ...b, content: b.content.map((c) => (c.type === "text" ? { ...c, text: s.text(c.text) } : c)) };
    // Pictures go as they are; provider-private payloads (signed reasoning) must be echoed back unchanged.
    default: return b;
  }
}
function restoreBlock(s: MaskSession, b: Block): Block {
  if (b.type === "text") return { ...b, text: s.restore(b.text) };
  if (b.type === "tool_use") return { ...b, input: s.restoreDeep(b.input) };
  return b;
}

/** The request as it may leave, and the session that can put the values back. Throws (fail closed) on any problem. */
export function maskRequest(userId: string | null, req: TurnRequest): { req: TurnRequest; session: MaskSession } {
  let session: MaskSession;
  let masked: TurnRequest;
  try {
    session = new MaskSession(userId, context.policy(userId));
    const messages: ChatMessage[] = req.messages.map((m) => ({ ...m, content: m.content.map((b) => maskBlock(session, b)) }));
    masked = { ...req, system: session.text(req.system), messages };
  } catch (err) {
    console.error("[secret masking]", (err as Error)?.message ?? err);
    throw new ProviderError(context.failedText(userId), { transient: false });
  }
  const found = [...session.found.values()];
  try { if (found.length) context.record(userId, found); } catch { /* the list on the page must never stop a call */ }
  const blocked = found.filter((f) => f.blocked);
  if (blocked.length) throw new ProviderError(context.blockedText(userId, [...new Set(blocked.map((f) => f.kind))]), { transient: false });
  return { req: masked, session };
}

/** Streamed text with the placeholders put back, holding back the tail that may be the start of one. */
export function restoringStream(session: MaskSession, emit: (delta: string) => void): { push(delta: string): void; flush(): void } {
  let held = "";
  return {
    push(delta: string) {
      const buf = held + delta;
      const open = buf.lastIndexOf("«");
      const cut = open >= 0 && buf.indexOf("»", open) < 0 && buf.length - open < MAX_PLACEHOLDER ? open : buf.length;
      held = buf.slice(cut);
      const out = buf.slice(0, cut);
      if (out) emit(session.restore(out));
    },
    flush() { if (held) { const out = held; held = ""; emit(session.restore(out)); } },
  };
}

/** The provider as handed out to a turn: every call masked on the way out, values put back on the way in. */
export function withMasking(p: LlmProvider, userId: string | null | undefined): LlmProvider {
  if ((p as { masked?: boolean }).masked) return p;
  const uid = userId ?? null;
  async function runTurn(req: TurnRequest): Promise<TurnResult> {
    const { req: out, session } = maskRequest(uid, req);
    const text = req.onText ? restoringStream(session, req.onText) : null;
    let result: TurnResult;
    try {
      result = await p.runTurn({ ...out, ...(text ? { onText: (d: string) => text.push(d) } : {}) });
    } finally { text?.flush(); }
    return { ...result, content: result.content.map((b) => restoreBlock(session, b)), ...(result.detail ? { detail: session.restore(result.detail) } : {}) };
  }
  // Everything else (id, label, models, a provider's own flags) is read from the provider itself.
  return Object.defineProperties(Object.create(p) as LlmProvider, { runTurn: { value: runTurn }, masked: { value: true } });
}
/** The provider a masking wrapper stands for (the object itself when it is not one): lets a test check nothing else wraps it. */
export const maskedBase = (p: LlmProvider): LlmProvider => (Object.prototype.hasOwnProperty.call(p, "masked") ? (Object.getPrototypeOf(p) as LlmProvider) : p);
