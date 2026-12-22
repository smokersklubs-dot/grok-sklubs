import { q } from "./db.js"; import { addressesIn } from "./htmlscan.js";
import { tr } from "./i18n.js";
import { findSecrets, type Locale } from "./shared.js";
import type { ShareFinding, ShareFindingKind } from "./sharechecktypes.js";
import { hiddenValuesOf, memories } from "./store.js";

/**
 * Spec 09, V1-062 / V1-063 — what must not leave for a shared or outside audience, found without any model call.
 *
 * One deterministic pass over a text about to go out (a reply posted in a group chat, an email to someone outside the
 * team, a Slack post, a text file attached to an email). It finds, and takes out of a « safe » copy:
 *  - spans: secrets (shared.ts findSecrets, the same patterns that mask pasted secrets), values of the owner's vault
 *    (store.ts hiddenValuesOf, exact), payment card numbers (Luhn-checked), IBANs, email addresses and phone numbers —
 *    except those the audience already knows (said in that group, the email's own recipients…);
 *  - sentences: a line of the bot's private memory or of a person's private preferences (memberprefs.ts) quoted word for
 *    word (8 words in a row, or the whole line when it is shorter), words from a private conversation (8 words in a row
 *    of a message someone wrote in another thread: groups, contacts and calls), an internal cost or spending figure (groups only), an
 *    internal marker (« confidentiel », « usage interne », « internal only »… — taken out in a group, only flagged for an
 *    email: a document marked internal is not made shareable by removing the word).
 * Nothing here decides: the callers hold the message and show the owner both versions (audiencecheck.ts for groups,
 * the approval card for emails and posts: agent/sharegate.ts). It errs on the side of asking.
 */

export type Audience = "group" | "external";
export interface ShareContext {
  userId: string;
  botId: string;
  locale: Locale;
  audience: Audience;
  /** What this audience already knows (its own messages, the recipients' addresses): not a finding when repeated. */
  known: string[];
  /** Private messages (other threads) whose words must not be repeated: a group, an outside contact, a phone call. */
  privateTexts?: string[];
  /** Extra private lines (a person's preferences) checked like memory lines. */
  prefLines?: string[];
}
export interface ShareCheck { findings: ShareFinding[]; safe: string; changed: boolean }

/** Kinds that hold an email or a post on their own (V1-063); the others only show on a card that asks anyway. */
export const HIGH: ReadonlySet<ShareFindingKind> = new Set(["secret", "vault", "card", "iban", "memory", "member_pref", "private_chat"]);
export const isHigh = (findings: ShareFinding[]) => findings.some((f) => HIGH.has(f.kind));

const RUN = 8;
const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const PHONE = /(?<![\w+@.])(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{1,4}\)?[\s.-]?){2,6}\d{2,4}(?![\w@])/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g;
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g;
const INTERNAL = /\b(?:strictement confidentiel|confidentiel|usage interne|interne uniquement|ne pas diffuser|ne pas transmettre|internal only|internal use only|confidential|do not share|do not forward|not for distribution|vertraulich|nur fur den internen gebrauch|nicht weitergeben|confidencial|solo uso interno|uso interno|no difundir|riservato|confidenziale|non divulgare|nao divulgar)\b|内部使用|机密|保密/;
const AMOUNT = /(?:[€$£]\s?\d|(?<!\d[\s.,]*)\d[\d\s.,]*\s?(?:€|eur\b|euros?\b|\$|usd\b|dollars?\b)|(?<!\b\d+[\s.,]+)\b\d[\d\s.,]*\s?(?:tokens?|credits?|credits)\b)/i;
const COST_WORDS = /\b(?:cout|couts|coute|coutent|cost|costs|depense|depenses|depenserai|spent|spend|spending|budget|facture|facturation|invoice|marge|margin|salaire|salary|tarif interne|prix d'achat|purchase price|kosten|ausgaben|gasto|gastos|costo|costi|custo|custos|成本|花费|预算)\b/;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Masked sample of a value for the owner's card: « ab…yz ». */
const masked = (v: string) => (v.length <= 6 ? "•••" : `${v.slice(0, 2)}…${v.slice(-2)}`);
const clipLine = (s: string, n = 70) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

interface Span { start: number; end: number; kind: ShareFindingKind; value: string }

/** Every sensitive span of `text`, earliest first, overlaps dropped (the first pattern wins). */
function spans(text: string, ctx: ShareContext): Span[] {
  const all: Span[] = [];
  const knownFold = fold(ctx.known.join("\n"));
  const knownDigits = ctx.known.join("\n").replace(/\D/g, " ");
  const add = (kind: ShareFindingKind, start: number, value: string) => all.push({ kind, start, end: start + value.length, value });
  for (const s of findSecrets(text)) add("secret", s.start, s.value);
  for (const v of hiddenValuesOf(ctx.userId)) {
    if (v.length < 4) continue;
    for (let at = text.indexOf(v); at >= 0; at = text.indexOf(v, at + v.length)) add("vault", at, v);
  }
  // A number the audience gave itself (or the owner dictated for this send) is not a finding; a secret always is.
  const knownCompact = ctx.known.join("\n").replace(/[\s-]/g, "").toLowerCase();
  const said = (v: string) => knownCompact.includes(v.replace(/[\s-]/g, "").toLowerCase());
  for (const m of text.matchAll(IBAN)) if (/\d{6,}/.test(m[0].replace(/\s/g, "")) && !said(m[0])) add("iban", m.index ?? 0, m[0]);
  for (const m of text.matchAll(CARD)) { const d = m[0].replace(/\D/g, ""); if (d.length >= 13 && d.length <= 19 && luhn(d) && !said(d)) add("card", m.index ?? 0, m[0]); }
  for (const m of addressesIn(text)) if (!knownFold.includes(m[0].toLowerCase())) add("email", m.index ?? 0, m[0]);
  for (const m of text.matchAll(PHONE)) {
    const d = m[0].replace(/\D/g, "");
    if (d.length < 9 || d.length > 15) continue;
    if (/^\d{4}[-/.]\d{2}[-/.]\d{2}/.test(m[0].trim())) continue; // a date, not a number to call
    if (knownDigits.replace(/\s/g, "").includes(d)) continue;
    add("phone", m.index ?? 0, m[0]);
  }
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Span[] = [];
  for (const s of all) if (!out.length || s.start >= out[out.length - 1].end) out.push(s);
  return out;
}

/** Runs of RUN words (and whole short lines) of private lines, minus those the audience already said. */
class Quotes {
  private runs = new Map<string, ShareFindingKind>();
  private short: { line: string; kind: ShareFindingKind }[] = [];
  constructor(private knownWords: string) {}
  add(text: string, kind: ShareFindingKind, shortToo: boolean) {
    const w = words(text);
    if (w.length >= RUN) {
      for (let i = 0; i + RUN <= w.length; i++) {
        const k = w.slice(i, i + RUN).join(" ");
        if (!this.runs.has(k) && !this.knownWords.includes(` ${k} `)) this.runs.set(k, kind);
      }
    } else if (shortToo && w.length >= 4) {
      const line = w.join(" ");
      if (!this.knownWords.includes(` ${line} `)) this.short.push({ line, kind });
    }
  }
  /** The kind of private words this sentence repeats, or null. */
  find(sentence: string): ShareFindingKind | null {
    const w = words(sentence);
    for (let i = 0; i + RUN <= w.length; i++) { const k = this.runs.get(w.slice(i, i + RUN).join(" ")); if (k) return k; }
    if (this.short.length) { const all = ` ${w.join(" ")} `; for (const s of this.short) if (all.includes(` ${s.line} `)) return s.kind; }
    return null;
  }
}

/** Sentences (and lines) with their place in the text. */
function sentences(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const re = /(?<![^\n.!?。！？])[^\n.!?。！？]+(?:[.!?。！？]+|$)/g;
  for (const m of text.matchAll(re)) { if (m[0].trim()) out.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, text: m[0] }); }
  return out;
}

/** The bot's private memory lines (active and contested; archived ones are not used anyway). */
const memoryLines = (botId: string) => memories.usable(botId, 500).map((m) => m.text);
/** Every person's private preference lines with this bot (memberprefs.ts). */
export const prefLinesOf = (botId: string) => q.all<{ text: string }>("SELECT text FROM member_prefs WHERE bot_id = ?", botId).map((r) => r.text);

/** The check: what was found, and the text with those parts replaced by « [retiré] ». */
export const checkShare = (text: string, ctx: ShareContext): ShareCheck => shareChecker(ctx)(text);

/** The same check for a text that grows (a reply read out as it is written): the private lines are gathered once. */
export function shareChecker(ctx: ShareContext): (text: string) => ShareCheck {
  const knownWords = ` ${words(ctx.known.join("\n")).join(" ")} `;
  const quotes = new Quotes(knownWords);
  for (const l of memoryLines(ctx.botId)) quotes.add(l, "memory", true);
  for (const l of ctx.prefLines ?? prefLinesOf(ctx.botId)) quotes.add(l, "member_pref", true);
  for (const t of ctx.privateTexts ?? []) quotes.add(t, "private_chat", false);
  return (text) => checkWith(text, ctx, quotes);
}

function checkWith(text: string, ctx: ShareContext, quotes: Quotes): ShareCheck {
  const placeholder = tr(ctx.locale, "[removed]");
  const counts = new Map<ShareFindingKind, ShareFinding>();
  const note = (kind: ShareFindingKind, example: string) => { const f = counts.get(kind); if (f) f.count++; else counts.set(kind, { kind, count: 1, example }); };
  const cut: { start: number; end: number }[] = [];
  for (const s of spans(text, ctx)) {
    note(s.kind, s.kind === "email" || s.kind === "phone" ? s.value.trim() : masked(s.value.replace(/\s/g, "")));
    cut.push(s);
  }
  for (const s of sentences(text)) {
    const folded = fold(s.text);
    let kind: ShareFindingKind | null = quotes.find(s.text);
    if (!kind && INTERNAL.test(folded) && !INTERNAL.test(fold(ctx.known.join("\n")))) {
      note("internal", clipLine(s.text));
      if (ctx.audience === "external") continue; // flagged only: see the header
      kind = "internal";
    } else if (kind) note(kind, clipLine(s.text));
    if (!kind && ctx.audience === "group" && AMOUNT.test(folded) && COST_WORDS.test(folded)) { kind = "cost"; note("cost", clipLine(s.text)); }
    if (kind) cut.push({ start: s.start + (s.text.length - s.text.trimStart().length), end: s.end });
  }
  if (!cut.length) return { findings: [...counts.values()], safe: text, changed: false };
  // Merge the parts to take out (a sentence may hold spans), then rebuild.
  cut.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: { start: number; end: number }[] = [];
  for (const c of cut) { const last = merged[merged.length - 1]; if (last && c.start <= last.end) last.end = Math.max(last.end, c.end); else merged.push({ ...c }); }
  let safe = "", at = 0;
  for (const m of merged) { safe += text.slice(at, m.start) + placeholder; at = m.end; }
  safe += text.slice(at);
  // A sentence cut out leaves its line ending behind: keep the layout, drop doubled placeholders.
  safe = safe.split(`${placeholder} ${placeholder}`).join(placeholder);
  return { findings: [...counts.values()], safe, changed: safe !== text };
}

/** A short list of what was found, in words, for a notice: « un secret, une adresse e-mail ». */
export function findingsText(locale: Locale, findings: ShareFinding[]): string {
  const label: Record<ShareFindingKind, string> = {
    secret: "a secret (key, token or password)", vault: "a value from your vault", card: "a payment card number", iban: "a bank account number",
    email: "an email address", phone: "a phone number", memory: "a line of its private memory", member_pref: "a person's private preference",
    private_chat: "words from a private conversation", internal: "something marked internal", cost: "an internal cost", unread_file: "a file it could not read",
  };
  return findings.map((f) => tr(locale, label[f.kind])).join(", ");
}
