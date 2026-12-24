import { brandSection } from "../brand-scope.js";
import { emit } from "../bus.js";
import { deepClaims, looksMarketing, plainText, supportedBy } from "../claimcheck.js";
import { brandName, checkForUser, FactError, facts, factSettings } from "../facts.js";
import type { ClaimsCard, FactCategory } from "../facttypes.js";
import { FACT_CATEGORIES } from "../facttypes.js";
import { tr } from "../i18n.js";
import type { ToolSpec, ToolUseBlock } from "../llm/types.js";
import { audit, clip, rows, type BotRecord, type UserRecord } from "../store.js";
import { sideAsk, sideModelRef } from "./sidemodel.js";
import type { BuiltinTool, ToolOutput } from "./tools.js";

/**
 * « Faits validés » on the bot's side (facts.ts, claimcheck.ts):
 *  - fact_propose: a bot PROPOSES a fact (it never validates one); the owner sees it in Réglages → Pages → Faits validés.
 *  - claims_check: a bot checks a text before delivering it (optionally with the side model, agent/sidemodel.ts).
 *  - flagClaimsAfterTool (loop.ts afterTool): when a tool that produces content (a page, an artifact, a saved text, a
 *    live document, an email, a video plan, an app's post…) went through with marketing content, its claims are checked.
 *    Claims no validated fact backs are FLAGGED — a note in the tool's result tells the bot to rewrite without them or to
 *    propose the fact, and a « claims » card shows them to the owner — never removed.
 *  - flagClaimsInReply (loop.ts, end of turn): the same for marketing text written in the reply itself (a post, a slogan).
 * Only when the account's claims check is on (on by default). Each claim is flagged once per turn.
 */
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

/** Built-in tools whose arguments are content for someone to read. */
const CONTENT_TOOLS = new Set([
  "page_publish", "page_edit", "artifact_create", "artifact_update", "artifact_react_create", "artifact_react_update",
  "file_save", "doc_live_edit", "bot_email_send", "video_studio_create", "video_studio_update", "video_studio_edit",
  "video_studio_series", "video_studio_plan", "video_studio_plan_revise", "creation_render",
]);
/** App tools (connectors) that publish or write content: by their name. */
const CONTENT_APP = /post|publish|tweet|caption|product|listing|campaign|newsletter|(^|_)ads?($|_)|creative|article|blog|page/i;
/** Arguments that are not words for a reader (paths, code, settings). */
const NOT_WORDS = /^(path|paths|url|urls|src|href|id|ids|token|name|filename|file|folder|javascript|css|js|style|styles|code|theme|aspect|motion|kind|color|colors|font|fonts|visibility|language|locale|mime|type|technique|audio|mix|clips|seq|version|find|old|old_text|search)$|\.(css|js|mjs|ts|tsx|py|json|svg|ya?ml)$/i;
const TEXT_FILE = /\.(md|markdown|txt|html?|rtf)$/i;

/** The words a call hands to readers, from its arguments (HTML made visible, code left out), bounded. */
export function contentOf(input: Record<string, unknown>, budget = 60_000): string {
  const out: string[] = [];
  let left = budget;
  const walk = (v: unknown, key: string, depth: number) => {
    if (left <= 0 || depth > 6 || NOT_WORDS.test(key)) return;
    if (typeof v === "string") { const t = plainText(v).slice(0, left); if (t.trim()) { out.push(t); left -= t.length; } return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key, depth + 1); return; }
    if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(input, "", 0);
  return out.join("\n");
}

/** Claims already flagged in a turn (normalised text), so a claim is shown once. */
const flagged = new WeakMap<object, Set<string>>();

/** The claims of `text` no validated fact backs, minus those already flagged in this turn; null when nothing to flag. */
function unsupported(turn: object, bot: BotRecord, text: string): { text: string; kinds: FactCategory[] }[] | null {
  const { userId } = bot;
  const sectionId = brandSection(bot);
  if (!text.trim() || !factSettings.checkClaims(userId) || !looksMarketing(text, brandName(userId, sectionId))) return null;
  const seen = flagged.get(turn) ?? new Set<string>();
  const out = checkForUser(userId, text, sectionId).filter((c) => !c.supported && !seen.has(c.text.toLowerCase()));
  if (!out.length) return null;
  for (const c of out) seen.add(c.text.toLowerCase());
  flagged.set(turn, seen);
  return out.map(({ text, kinds }) => ({ text, kinds }));
}

const CARD_CLAIMS = 12;
/**
 * Off since 22/12/2026: the owner never sees an « Allégations à vérifier » card they did not ask for (AGENTS.md rule 0,
 * docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md). The check still runs: the bot gets the note and corrects its own text,
 * and the owner can ask for claims_check. Cards already in a conversation keep working (POST …/claims).
 */
export const CLAIMS_CARD = false;
function postCard(bot: BotRecord, thread: number | undefined, where: string, claims: { text: string; kinds: FactCategory[] }[]) {
  if (!CLAIMS_CARD) return;
  const card: ClaimsCard = { type: "claims", sectionId: brandSection(bot), where: clip(where, 120), claims: claims.slice(0, CARD_CLAIMS), total: claims.length, status: "pending" };
  rows.append(bot, { kind: "card", card }, thread);
}

/** The note added to the tool's result for the model (English, like every instruction to the model). */
export const flagNote = (claims: { text: string }[]) =>
  `[Claims check] This content states ${claims.length} commercial claim(s) that no validated fact in this project or workspace backs: ${claims.slice(0, CARD_CLAIMS).map((c) => `« ${clip(c.text, 160)} »`).join("; ")}. They are flagged to the owner, not removed. Rewrite the content without them (or with only what the validated facts say), or, if one is true, propose it with fact_propose (with where the proof is) and tell the owner it waits for their validation. Never present it as a fact meanwhile.`;

/** After a content tool went through (loop.ts afterTool): flags its unbacked marketing claims. */
export function flagClaimsAfterTool(turn: { bot: BotRecord; user: UserRecord; thread?: number; builtin: Map<string, BuiltinTool>; remote: Map<string, { remoteName: string; connectorName: string }> }, call: ToolUseBlock, out: ToolOutput): ToolOutput {
  if (out.isError) return out;
  const remote = turn.remote.get(call.name);
  if (!(CONTENT_TOOLS.has(call.name) || (remote && CONTENT_APP.test(remote.remoteName)))) return out;
  if (call.name === "file_save" && !TEXT_FILE.test(String(call.input?.filename ?? ""))) return out;
  try {
    const claims = unsupported(turn, turn.bot, contentOf(call.input ?? {}));
    if (!claims) return out;
    const loc = turn.user.locale;
    const label = turn.builtin.get(call.name)?.label;
    const named = String(call.input?.title ?? call.input?.name ?? call.input?.filename ?? call.input?.subject ?? "").trim();
    postCard(turn.bot, turn.thread, `${label ? tr(loc, label) : remote ? `${remote.connectorName}: ${remote.remoteName}` : call.name}${named ? ` — ${clip(named, 60)}` : ""}`, claims);
    const note = flagNote(claims);
    return { ...out, content: typeof out.content === "string" ? `${out.content}\n\n${note}` : [...out.content, { type: "text", text: note }] };
  } catch { return out; } // the check never breaks a tool that went through
}

/** At the end of a turn that replied (loop.ts): flags unbacked marketing claims written in the reply itself. */
export function flagClaimsInReply(turn: { bot: BotRecord; user: UserRecord; thread?: number; lastText: string }): void {
  try {
    if (turn.bot.kind !== "agent" || !turn.lastText) return;
    const claims = unsupported(turn, turn.bot, turn.lastText);
    if (claims) postCard(turn.bot, turn.thread, tr(turn.user.locale, "this reply"), claims);
  } catch { /* never in the way of a reply */ }
}

const CATEGORY_HELP = "certification (labels, norms), figure (numbers, ratings), reference (client or partner names), award, guarantee, superlative (n°1, the best, leader), origin (made in…), environment (recyclable…), history (since 1998…), other";

export const factTools: BuiltinTool[] = [
  {
    spec: {
      name: "fact_propose",
      description: "Propose a fact for the current project's or workspace's « faits validés » (a certification, a figure, a client reference, an award, a guarantee…) that you want to state in marketing content. You can only PROPOSE: the owner validates it (or not) with the buttons shown in this conversation, or later in Settings → Pages → Validated facts. Until then never present it as true. Give where the proof is (a certificate number, a document, a page) in source.",
      inputSchema: obj({
        text: str("The fact in one sentence, exactly as it may be stated, e.g. « Café certifié Agriculture Biologique par Ecocert »"),
        category: { type: "string", enum: [...FACT_CATEGORIES], description: CATEGORY_HELP },
        source: str("Where the proof is (certificate number, document, link)"),
      }, ["text"]),
    },
    activity: "planning", label: "Proposing a fact to validate", audited: true, detail: (a) => clip(String(a.text ?? ""), 50),
    run: async (a, c) => {
      try {
        const { fact, created } = facts.propose(c.bot.userId, c.bot, a);
        if (!created) return { content: `This fact is already in the base, ${fact.status === "validated" ? "validated by the owner: you may state it" : fact.status === "retracted" ? "retracted by the owner: do not state it" : "waiting for the owner's validation"}.`, summary: clip(fact.text, 80) };
        const loc = c.user.locale;
        const text = tr(loc, "{bot} proposes a fact to validate: “{text}”", { bot: c.bot.name, text: clip(fact.text, 200) });
        rows.append(c.bot, { kind: "notice", tone: "info", text, action: { kind: "proposal", target: "fact", id: fact.id, sectionId: brandSection(c.bot), status: "pending" } }, c.thread); // validated or ignored in the conversation
        audit(c.bot.userId, "account", text, c.bot.id);
        emit(c.bot.userId, { type: "pages" }); // the facts list lives in Réglages → Pages
        return { content: "Proposed. The owner sees it in this conversation with Validate and Ignore buttons: do not state it as true until they validate it.", summary: clip(fact.text, 80) };
      } catch (e) {
        if (e instanceof FactError) return { content: e.message, isError: true };
        throw e;
      }
    },
  },
  {
    spec: {
      name: "claims_check",
      description: "Check a marketing or sales text (a post, a product page, a slogan, a script) against the validated facts of the current project or workspace before you deliver it: lists its commercial claims and which ones no validated fact backs. deep: true also asks a small model for implicit claims (only when the account has one).",
      inputSchema: obj({ text: str("The text (HTML is read as its visible words)"), deep: { type: "boolean", description: "Also look for implicit claims with a small model" } }, ["text"]),
    },
    activity: "planning", label: "Checking claims", parallel: true, detail: (a) => clip(String(a.text ?? ""), 50),
    run: async (a, c) => {
      const text = String(a.text ?? "");
      if (!text.trim()) return { content: "Give the text to check.", isError: true };
      const sectionId = brandSection(c.bot);
      const list = facts.validated(c.bot.userId, sectionId);
      const brand = brandName(c.bot.userId, sectionId);
      const claims = checkForUser(c.bot.userId, text, sectionId);
      let deepNote = "";
      if (a.deep === true) {
        const ref = sideModelRef(c.bot);
        if (!ref) deepNote = "\n(No small model is available for this account: only the patterns were used.)";
        else {
          try {
            for (const x of await deepClaims(text, (system, prompt) => sideAsk(c.bot, ref, system, prompt, { maxTokens: 600, signal: c.signal, timeoutMs: 30_000 }))) {
              const f = supportedBy(x, list, brand);
              claims.push(f ? { ...x, supported: true, factId: f.id } : { ...x, supported: false });
            }
          } catch { deepNote = "\n(The small model did not answer: only the patterns were used.)"; }
        }
      }
      if (!claims.length) return { content: `No commercial claim found.${deepNote}`, summary: "0" };
      const byId = new Map(list.map((f) => [f.id, f]));
      const lines = claims.map((x) => x.supported ? `- BACKED « ${x.text} » by the fact « ${byId.get(x.factId!)?.text ?? ""} »` : `- NOT VALIDATED « ${x.text} » (${x.kinds.join(", ")})`);
      const bad = claims.filter((x) => !x.supported).length;
      return {
        content: `${claims.length} claim(s), ${bad} not backed by a validated fact:\n${lines.join("\n")}${bad ? "\nRewrite without the claims that are not validated, or propose them with fact_propose." : ""}${deepNote}`,
        summary: `${claims.length - bad}/${claims.length}`,
      };
    },
  },
];

