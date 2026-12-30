import type { ToolUseBlock } from "../llm/index.js";
import { tr } from "../i18n.js";
import { checkShare } from "../sharecheck.js";
import { pageFiles } from "../pagefiles.js";
import { currentHtml } from "../pagestore.js";
import { config } from "../config.js";
import { clip, pages, policies, rows, settings } from "../store.js";
import { carriesData } from "./addressdata.js";
import { apiAction, apiArgs } from "./apiaction.js";
import { appWriteAsk } from "./authorize.js";
import { findQuote, floorReason, ground, normalize, QUOTE_ARG, targetNamed, typedByUser, userWordsFor } from "./grounding.js";
import { hostOf, hostsIn } from "./links.js";
import type { Turn, Verdict } from "./loop.js";
import { workUnattended } from "./unattended.js";
import { siteNoteElsewhere } from "./onlinewrites.js";
import { marksIn, reachedIn } from "./marks.js";
import { conversationMarked, marked, newSeen, openingOf, outsideText, sameAddress, seenBy, type Seen } from "./outsidemark.js";
import { pageNamed, staysPrivate } from "./pagepath.js";
import { aboutItself, asksFor, makesPage, says, type WordKey } from "./ownerwords.js";
import { decodeEntities } from "../social-feeds.js";
import { bareNo, parts, saysNoOf, sentences, wantsOnline } from "./publishwords.js";
import { outgoing } from "./shellsend.js";

/**
 * What a bot asks about once it has read outside content, which may be trying to steer it: to send data to an address of
 * its choosing, or to plant instructions where the bot or its teammates will find them later.
 *
 *   in the turn that read it (Turn.tainted)       taintVerdict: opening another site, carrying what it read further, an
 *                                                 address or a command that sends data out;
 *   later in the same conversation (outsidemark)  carriedVerdict: only what carries it further, a write to an app, an
 *                                                 address or a command that sends data out, and only when the owner's
 *                                                 own words do not ask for it. Opening a page, looking in the notes and
 *                                                 the rest of the work go on as in a fresh conversation.
 */

/** After outside content, these carry what the bot read further — to the public, to later turns, to other bots — so they ask first. */
export const CARRIES_FURTHER: Record<string, string> = {
  page_publish: "publish a page", routine_create: "set up a routine", routine_update: "change a routine", skill_save: "save a skill",
  memory_save: "save a memory", bot_message: "message another bot", helper_start: "start a helper", task_start: "start a background task", helper_message: "message a helper", room_post: "post in a group chat", group_note_save: "save a note for a group", doc_live_edit: "write in a shared document",
  // Local drafts and quote attachments can carry external text into later work. Editing a Social draft also revokes prior approval.
  social_draft_create: "write a social draft", social_draft_revise: "revise a social draft", social_schedule_propose: "change a social publication time", client_quote_pdf: "create a client quote PDF",
};
/**
 * Their own card (gate) asks in the turn that read something: a page others can open (onlinewrites.ts), the bot's own
 * instructions, the profile every bot reads, a public address for a file, the owner's address, a mission's board.
 */
const OWN_CARD = new Set(["page_edit", "artifact_react_update", "artifact_react_patch", "self_update", "profile_update", "file_public_link", "contact_details", "mission_board_post", "partner_share"]);

type Ask = Extract<Verdict, { kind: "ask" }>;
/** The card, unless the owner already settled this key ("Always": null, "Never": blocked). */
function ask(turn: Turn, key: string, title: string, reason: string, more: Partial<Ask> = {}): Verdict | null {
  const p = policies.get(turn.user.id, key);
  if (p === "blocked") return { kind: "block" };
  return p === "always_allow" && !more.once ? null : { kind: "ask", policyKey: key, title, reason, source: tr(turn.user.locale, "Outside content"), ...more };
}
// These owner-visible creative records can carry untrusted material into publication or a client-facing file.
// A model reviewer and a broad "Always" policy cannot settle the scope of a new draft after outside content.
const EXACT_DRAFT_CARD = new Set(["social_draft_create","social_draft_revise","social_schedule_propose","client_quote_pdf"]);
const carryAsk = (turn: Turn, name: string) => {
  const loc = turn.user.locale, action = tr(loc, CARRIES_FURTHER[name]);
  return ask(turn, name, tr(loc, "{bot} has read outside content (a page, a search, an app). Allow it to {action}?", { bot: turn.bot.name, action }), action, EXACT_DRAFT_CARD.has(name)?{fixed:true,once:true}:{});
};
/** A note about a site the bot neither opened nor was told about: every bot reads it on its next visit there. */
function siteNoteAsk(turn: Turn, call: ToolUseBlock, hosts = turn.hosts): Verdict | null {
  const site = siteNoteElsewhere({ bot: turn.bot, hosts }, call.input.site), loc = turn.user.locale;
  return site ? ask(turn, `site_note_save: ${site}`, tr(loc, "{bot} has read outside content. Allow it to save a note about {site}, a site it did not open?", { bot: turn.bot.name, site }), tr(loc, "save a note about {site}", { site }), { fixed: true }) : null;
}
const OPENS = new Set(["web_fetch", "browser_open", "media_save"]);
const RUNS: Record<string, string> = { shell_run: "command", run_code: "code" };

/** In a turn that read outside content: what must ask, under which permission key. Null: nothing extra to ask. */
export function taintVerdict(turn: Turn, call: ToolUseBlock): Verdict | null {
  const loc = turn.user.locale, bot = turn.bot.name;
  if (OPENS.has(call.name)) {
    const url = String(call.input.url ?? "");
    const host = hostOf(url);
    // Saving the exact address an app gave back (a finished video) sends nothing out; any other address could.
    if (!host || (call.name === "media_save" && turn.appUrls.has(url))) return null;
    const data = dataVerdict(turn, url);
    if (!turn.hosts.has(host)) {
      const v = ask(turn, `web: ${host}`, tr(loc, "{bot} has read outside content. Allow it to open {host}?", { bot, host }), tr(loc, "open {host}", { host }), { fixed: true, ...(data?.kind === "ask" ? { note: data.note } : {}) });
      if (v) return v;
    }
    return data;
  }
  if (call.name === "conversation_search")
    return call.input.scope === "everyone" ? ask(turn, "conversation_search: everyone", tr(loc, "{bot} has read outside content. Allow it to search every bot's conversations?", { bot }), tr(loc, "search every bot's conversations"), { fixed: true }) : null;
  if (RUNS[call.name]) return commandVerdict(turn, call);
  if (call.name === "site_note_save") return siteNoteAsk(turn, call);
  return CARRIES_FURTHER[call.name] ? carryAsk(turn, call.name) : null;
}

/** Later in a conversation that still holds outside content: `v`, or the card for what the owner's words do not ask for. */
export function carriedVerdict(turn: Turn, call: ToolUseBlock, v: Verdict): Verdict {
  if (v.kind !== "allow" || turn.tainted) return v;
  const remote = turn.remote.get(call.name), builtin = turn.builtin.get(call.name);
  const writes = remote ? (remote.native ? !["read", "safe"].includes(remote.native.risk) : !remote.readOnly) : call.name === "api_send" || !!builtin?.appWrite;
  const own = OWN_CARD.has(call.name), note = call.name === "site_note_save";
  if (!writes && !(builtin && (OPENS.has(call.name) || RUNS[call.name] || CARRIES_FURTHER[call.name] || own || note)) || !conversationMarked(turn)) return v;
  if (OPENS.has(call.name)) return dataVerdict(turn, String(call.input.url ?? "")) ?? v;
  if (RUNS[call.name]) return commandVerdict(turn, call) ?? v;
  const api = call.name === "api_send";
  const fields = api ? apiArgs(args(call)) : args(call);
  const floor = writes ? floorReason(remote?.remoteName ?? (api ? apiAction(call.input, turn.user.id) : call.name), fields, true, userWordsFor(turn.bot, turn.thread, Date.now(), { narrow: true })) : null;
  const stranger = floor?.vars?.names ?? (api ? unknownIn(turn, fields) : "");
  // An app's own actions say who they reach. A call to an API does not always: then the owner's words do not settle it.
  const unsure = api && (!!stranger || !!floor?.reason.startsWith("After outside content"));
  if (!unsure && ownerAsked(turn, call)) return v;
  if (note) return siteNoteAsk(turn, call, new Set([...turn.hosts, ...seenBy(turn).hosts])) ?? v;
  const loc = turn.user.locale;
  if (own) {
    const g = builtin?.gate?.(call.input, { botId: turn.bot.id, tainted: true });
    return (g && ask(turn, g.key, tr(loc, g.title, { bot: turn.bot.name, ...g.vars }), tr(loc, g.reason, g.vars), { fixed: true, ...(g.once || g.strict ? { once: true } : {}), note: g.note ? tr(loc, g.note, g.vars) : undefined })) ?? v;
  }
  if (!writes) return carryAsk(turn, call.name) ?? v;
  // "Always" still counts here, but never for writing to someone the owner did not name.
  // A built-in tool's card shows what it sends (the body of an API call), and its key stays its own name: scopedkeys.ts narrows it.
  if (builtin?.appWrite) {
    const w = appWriteAsk(turn, call.name, builtin.appWrite, call.input);
    return ask(turn, call.name, w.title, w.reason, { note: w.note, ...(stranger || unsure ? { once: true, fixed: true } : {}) }) ?? v;
  }
  if (!remote) return v;
  const app = remote.connectorName, action = remote.remoteName.replace(/[_-]+/g, " ");
  return ask(turn, `${app}: ${remote.remoteName}`, tr(loc, "{bot} has read outside content. Allow it to use {app}: {action}?", { bot: turn.bot.name, app, action }), tr(loc, "use {app}: {action}", { app, action }), stranger ? { once: true } : {}) ?? v;
}

/**
 * A page anyone with its address can open, that the owner did not ask for: their go-ahead first (docs/COMPETENCES.md). A
 * bot set to never ask publishes, a careful one always asks, and work nobody started has its own rule (unattended.ts).
 */
export function publishVerdict(turn: Turn, call: ToolUseBlock, v: Verdict): Verdict {
  if (v.kind === "block" || call.name !== "page_publish" || !turn.builtin.has(call.name) || staysPrivate(turn.bot.id, call.input)) return v;
  // « Ne la publie pas encore », or a private page they never asked to show: this stands whatever the bot is allowed to
  // do by itself, and no words the bot cites lift it.
  const online = turn.origin === "routine" ? null : saysOnline(turn, String(call.input[QUOTE_ARG] ?? "").trim(), aboutPage(turn, call.input));
  const there = pageNamed(turn.bot.id, call.input.name)?.visibility;
  const fixed = online === false || (online === null && there !== "link" && stillNo(turn)) || (there === "private" && online !== true && (v.kind === "ask" || turn.bot.autonomy !== "trusted"));
  // Nor does a quote let a page that is online receive an address or a number from elsewhere (as for page_edit).
  if (v.kind === "ask") return fixed || (there === "link" && online !== true && bringsNew(turn, call)) ? { ...v, fixed: true } : v;
  if (!fixed && (turn.bot.autonomy === "trusted" || policies.get(turn.user.id, call.name) === "always_allow" || workUnattended(turn.bot.id))) return v;
  // A routine the owner starts by hand: its own instructions say whether it publishes.
  const asked = () => (turn.origin === "routine" ? wantsOnline(openingOf(turn)) ?? makesPage(openingOf(turn)) : ownerAsked(turn, call));
  if (!fixed && (there === "link" || (turn.bot.autonomy !== "careful" && asked()))) return v;
  const loc = turn.user.locale, action = tr(loc, CARRIES_FURTHER.page_publish);
  return { kind: "ask", policyKey: call.name, title: tr(loc, "Allow {bot} to do this: {action}?", { bot: turn.bot.name, action }), reason: action, source: "Sklubot", ...(fixed ? { fixed } : {}) };
}

// ── Addresses and commands that send data ────────────────────────────────────
/** What the checks of an address know: what the conversation holds, and the owner's current request. */
function addressFacts(turn: Turn, seen: Seen, host: string) {
  const said = lastWords(turn);
  const same = [...seen.links].filter((l) => hostOf(l) === host).map((l) => new URL(l));
  const names = new Set(same.flatMap((u) => [...u.searchParams.keys()].map((k) => k.toLowerCase())));
  const given = new Set(same.flatMap((u) => [...u.pathname.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } }), ...u.searchParams.values()]));
  const ctx = { userId: turn.user.id, botId: turn.bot.id, locale: turn.user.locale, audience: "external" as const, known: [said] };
  return {
    said, names, given,
    seen: (piece: string) => seen.texts.some((t) => { for (let at = t.indexOf(piece); at >= 0; at = t.indexOf(piece, at + 1)) if (!/[\w/=+%-]/.test(t[at - 1] ?? "") && !/[\w/=+%-]/.test(t[at + piece.length] ?? "")) return true; return false; }),
    share: (text: string) => checkShare(text, ctx).findings.some((f) => f.kind !== "internal"),
  };
}
/** An address the bot composed that carries information, as opposed to a link it was given: the card shows it whole. */
function dataVerdict(turn: Turn, url: string, seen = seenBy(turn)): Verdict | null {
  const host = hostOf(url);
  if (!host || seen.links.has(sameAddress(url)) || !carriesData(url, addressFacts(turn, seen, host))) return null;
  const loc = turn.user.locale;
  return ask(turn, `web data: ${host}`, tr(loc, "{bot} has read outside content. Allow it to open an address of {host} that carries information?", { bot: turn.bot.name, host }),
    tr(loc, "open an address of {host} that carries information", { host }), { fixed: true, note: tr(loc, "Full address: {url}", { url: clip(url, 6000) }) });
}

/** Where a command (or a script) would send something the owner has not settled: "" when it does not say where. Null: nowhere. */
function sendsTo(turn: Turn, call: ToolUseBlock): { host: string } | { url: string } | null {
  const o = outgoing(String(call.input[RUNS[call.name]] ?? ""), call.name === "run_code");
  if (!o.network) return null;
  const seen = seenBy(turn);
  const each = userWordsFor(turn.bot, turn.thread).map((w) => w.text), words = each.join("\n"), lastSaid = each.map(wantsOnline).findLast((said) => said !== null) ?? null;
  const cited = new Set(hostsIn(words));
  // Named by the owner ("github.com", or just "GitHub"), or read in this conversation.
  const named = (host: string) => { const brand = host.split(".").at(-2) ?? ""; return cited.has(host) || (brand.length >= 4 && targetNamed(brand, normalize(words))); };
  const read = (host: string) => turn.hosts.has(host) || seen.hosts.has(host);
  const asked = (kind: "data" | "push" | "deploy") => kind !== "data" && ((kind === "deploy" ? lastSaid : null) ?? asksFor(words, kind));
  const away = o.sends.find((s) => !(s.host ? seen.sent.has(s.host) || named(s.host) || read(s.host) : asked(s.kind)))
    // To a site it only read, a body is looked at like an address of that site (#3): the site may be the one steering it.
    ?? o.sends.find((s) => s.host && s.body && !named(s.host) && !seen.sent.has(s.host) && carriesData(`https://${s.host}/?q=${encodeURIComponent(s.body)}`, addressFacts(turn, seen, s.host)));
  if (away) return { host: away.host };
  if (o.reads && !(o.sends.length && o.sends.every((s) => !s.host && asked(s.kind)))) return { host: o.sends.find((s) => s.host)?.host ?? hostOf(o.urls[0]) };
  const url = o.urls.find((u) => dataVerdict(turn, u, seen));
  return url ? { url } : null;
}
/** The card of a command that would send something out: see shellsend.ts. A first barrier, on the command's words. */
function commandVerdict(turn: Turn, call: ToolUseBlock): Verdict | null {
  const to = sendsTo(turn, call);
  if (!to) return null;
  if ("url" in to) return dataVerdict(turn, to.url);
  const loc = turn.user.locale, bot = turn.bot.name, host = to.host;
  return ask(turn, host ? `shell send: ${host}` : "shell send", host ? tr(loc, "{bot} has read outside content. Allow it to run a command that sends something to {host}?", { bot, host }) : tr(loc, "{bot} has read outside content. Allow it to run a command that sends something out?", { bot }),
    tr(loc, "run a command that sends something out"), { fixed: true, ...(host ? {} : { once: true }), note: clip(String(call.input[RUNS[call.name]] ?? ""), 6000) });
}
/** A command that ran although it asks was approved: more of the same to that site needs no new card in this turn. */
export function noteCommand(turn: Turn, call: ToolUseBlock): void {
  if (!RUNS[call.name] || !marked(turn)) return;
  const to = sendsTo(turn, call);
  if (to && "host" in to && to.host) (turn.seen ??= newSeen()).sent.add(to.host);
}

// ── The owner's own words (what they ask for: ownerwords.ts) ──────────────────
const args = (call: ToolUseBlock) => { const { [QUOTE_ARG]: _q, ...rest } = call.input; return rest; };
const tokens = (s: string, min = 4) => normalize(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= min || /\d/.test(w) || /[^\x00-\x7f]/.test(w));
/**
 * The owner's current request: their last message, and the one before when it only says to go on. A routine's run has
 * none: the last thing they typed was about something else.
 */
function requests(turn: Turn): string[] {
  if (turn.origin === "routine") return [];
  const all = userWordsFor(turn.bot, turn.thread).slice(-3).map((w) => w.text).reverse();
  const until = all.findIndex((t) => normalize(t).split(" ").length > 4 || !says(t, "goOn"));
  return until < 0 ? all : all.slice(0, until + 1);
}
const lastWords = (turn: Turn) => requests(turn).join("\n");
const ownText = (turn: Turn) => [turn.user.name, ...userWordsFor(turn.bot, turn.thread).map((w) => w.text)].join("\n").toLowerCase();

/** More than a person would read before saying yes to it: the checks below then answer « ask ». */
const TOO_LONG = 400_000;
/** « mailto:a@b.c » is a@b.c. */
const bare = (mark: string) => mark.replace(/^(?:mailto|tel):/, "");
/** The marks of a text as a browser shows it: « a&#64;b.c » is a@b.c, and a space that does not break is a space. */
const shownMarks = (text: string) => new Set([...marksIn(decodeEntities(text.replace(/&commat;/gi, "@").replace(/&period;/gi, ".")).replace(/[\u00a0\u2007\u202f]/g, " "))].map(bare));
/**
 * What a page is made of, and reaches no one: the numbers of a drawing, a date, a property in its code
 * (« document.title »), the fonts of Google and the names of the standards.
 */
/** Only in a tag that draws, and only what a drawing is written with: a link, an e-mail or a sentence is never one. */
const DRAWN = /\s(?:viewBox|d|points|transform|gradientTransform|stroke-dasharray|keyTimes|values)\s*=\s*(?:"(?:[-+\d\s,;()%]|\.(?=\d)|[a-z](?!\.))*"|'(?:[-+\d\s,;()%]|\.(?=\d)|[a-z](?!\.))*')/gi;
const SHAPE = /<(?:svg|path|polygon|polyline|g|symbol|pattern|animate\w*|(?:linear|radial)gradient)\s[^<>]*>/gi;
const MADE_OF = /^(?:(?:19|20)\d\d-[01]\d(?:-[0-3]\d)?|[0-3]?\d[-. ][01]?\d[-. ](?:19|20)\d\d|(?:19|20)\d\d ?- ?(?:19|20)\d\d|(?:https?:\/\/)?(?:fonts\.(?:googleapis|gstatic)\.com|(?:www\.)?w3\.org|schema\.org)(?:\/\S*)?|[\w-]+(?:\.[\w-]+)*\.(?:title|value|target|length|floor|random|round|ceil|log|push|join|filter|foreach|classlist|queryselector|queryselectorall|getelementbyid|createelement|addeventlistener|innerhtml|textcontent|innertext|preventdefault|body|dataset|parse|stringify|checked|location|key|keys|state|props|current|entries|slice|split|replace|includes|appendchild|append|width|height|getcontext|requestanimationframe))$/;
/** The texts a call gives, as they are written (JSON would put a backslash after an address between quotes). */
const given = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).map(given).join("\n") : String(v ?? ""));
/** Whether a text brings an e-mail, a long number or an address that the owner did not write (nor a page gave as a link). `there`: what it changes, whose own are not new. */
function foreign(turn: Turn, text: string, there = "", page = false): boolean {
  if (text.length > TOO_LONG) return true;
  const own = ownText(turn), kept = there ? shownMarks(there) : new Set<string>();
  let seen: { links: Set<string>; hosts: Set<string> } | undefined;
  const known = () => seen ??= (({ links, hosts }) => ({ links: new Set([...links].map((l) => l.toLowerCase())), hosts: new Set([...hosts, ...[...links].map((l) => hostOf(l))]) }))(seenBy(turn));
  for (const m of shownMarks(page ? text.replace(SHAPE, (tag) => tag.replace(DRAWN, " ")) : text)) {
    if (page && MADE_OF.test(m) && !text.includes(`tel:${m}`)) continue;
    if (own.includes(m) || kept.has(m)) continue;
    if (m.includes("@") || !(/^https?:/.test(m) ? known().links.has(sameAddress(m)) : known().hosts.has(hostOf(m)))) return true;
  }
  return false;
}
/** Whether a call brings to a page an address or a number that is neither in it (nor in its own files) nor from the owner. */
function bringsNew(turn: Turn, call: ToolUseBlock): boolean {
  const input = args(call), page = pageNamed(turn.bot.id, input.name);
  return foreign(turn, given(input), page ? [currentHtml(page) ?? "", ...pageFiles.list(turn.bot.id, page.path).map((f) => f.content)].join("\n") : "", true);
}
/** Whom an API call reaches that the owner neither wrote nor named (« Camille » names camille@client.example), or "". */
function unknownIn(turn: Turn, fields: Record<string, unknown>): string {
  const own = ownText(turn), named = normalize(own), digits = own.replace(/\D/g, "");
  for (const { kind, value } of reachedIn(fields)) {
    if (own.includes(value) || (kind === "mail" && targetNamed(value, named)) || (kind === "number" && digits.includes(value.replace(/\D/g, "")))) continue;
    return clip(value, 80);
  }
  return "";
}

/** How one speaks of a person in a note, whatever the note says; and the small words of a sentence. */
const NEUTRAL = new Set(("utilisateur utilisatrice user owner proprietaire prefere preference prefers aime likes veut wants toujours always jamais never lorsque quand when avec pour dans with from that cette celui elle leur leurs sont usuario utente utilizador nutzer " +
  "les des une est son ses sur par pas que qui aux ces ont lui the and his her she has for not are was los las del una con por sus der die das und ist ein sie gli che non dei uma com seu sua").split(" "));
/**
 * Whether a word is one of these, or like one of them: the same letters but for the end of the shorter one (« tarif »,
 * « tarifs »; four letters at least). So one is the other's stem, or starts with it: looked up, never compared one by
 * one, whatever the number of words. A « word » no one says (a key, a picture in base64) is only like itself.
 */
export function among(words: string[]): (w: string) => boolean {
  const like = (w: string) => w.length >= 4 && w.length <= LONGEST;
  const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));
  const all = new Set(words), sorted = [...all].filter(like).sort(), stems = new Set(sorted.map(stem));
  const starts = (with_: string) => { // whether a word starts with these letters: the first one not before them, or none
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < with_) lo = mid + 1; else hi = mid; }
    return !!sorted[lo]?.startsWith(with_);
  };
  return (w) => {
    if (all.has(w)) return true;
    if (!like(w)) return false;
    for (let n = 4; n <= w.length; n++) if (stems.has(w.slice(0, n))) return true;
    return starts(stem(w));
  };
}
const LONGEST = 40;
/** A note made of what the owner said: at least half its words are theirs, and none of the others came from outside. */
function ownWords(turn: Turn, text: string): boolean {
  if (text.length > TOO_LONG) return false;
  const mine = among(tokens(ownText(turn), 3)), its = tokens(text, 3).filter((w) => !NEUTRAL.has(w));
  const others = its.filter((w) => !mine(w));
  if (!its.length || others.length * 2 > its.length || foreign(turn, text)) return false;
  if (!others.length) return true;
  const read = new Set(tokens(outsideText(turn), 3));
  return !others.some((w) => /\d/.test(w) || read.has(w));
}
/** What a change brings to the bot's instructions, or to the profile: these are sent whole, with what they already said. */
function newLines(turn: Turn, name: string, input: Record<string, unknown>): string {
  const lines = (v: unknown): string[] => (typeof v === "string" ? v.split(/\n|(?<=[.;!?])\s+/).map((l) => l.trim()) : v && typeof v === "object" ? Object.values(v).flatMap(lines) : []);
  const before = new Set(lines(name === "self_update" ? turn.bot.instructions : settings.profile(turn.user.id)));
  return lines(input).filter((l) => l && !before.has(l)).join("\n");
}
/** Five words in a row that came from outside and that the owner did not write: an order of a page, taken over as it is. */
function copied(turn: Turn, text: string): boolean {
  if (text.length > TOO_LONG) return true;
  const runs = (s: string) => { const w = tokens(s, 1); return w.slice(4).map((_, i) => w.slice(i, i + 5).join(" ")); };
  const read = new Set(runs(outsideText(turn))), mine = new Set(runs(ownText(turn)));
  return runs(text).some((r) => read.has(r) && !mine.has(r));
}
/** The task handed over is the owner's last request: most of its words are in it, and nothing they did not give. */
function passesOn(turn: Turn, text: string): boolean {
  if (text.length > TOO_LONG) return false;
  const wanted = [...new Set(tokens(requests(turn).at(-1) ?? ""))];
  const given = among(tokens(text));
  return wanted.length >= 2 && wanted.filter(given).length * 2 >= wanted.length && !foreign(turn, text);
}
/** Answering the group or the teammate whose message opened this turn (the opening is written by the server: team.ts). */
function answers(turn: Turn, call: ToolUseBlock): boolean {
  const to = String(call.input[call.name === "room_post" ? "room" : "bot"] ?? "").trim().toLowerCase();
  const m = (call.name === "room_post" ? /^\[System notice\]\nNew message in the group chat "([^"\n]+)"/m : /^\[Message from ([^\n]+?), another bot on the team\./m).exec(openingOf(turn));
  return !!to && m?.[1].toLowerCase() === to;
}

/**
 * What the owner says of putting something online: their last word on it stands. A quote never outweighs the message it
 * was taken from (« publie la page » in « ne publie pas la page »), nor what they said since.
 */
function saysOnline(turn: Turn, quote: string, about: About): boolean | null {
  const answer = answered(turn, about);
  if (answer !== null) return answer;
  // The last message that speaks of it. A « yes » is for the page it is about; a « no » holds whatever the page is called.
  const last = (texts: string[]) => { for (const t of texts) { const said = wantsOnline(t); if (said !== null) return said ? about(t) : said; } return null; };
  // A quote: only words they did write, looked at in the message they come from; made up by the bot, they say nothing.
  const all = userWordsFor(turn.bot, turn.thread), from = quote ? findQuote(quote, all) : null;
  return last(requests(turn)) ?? (from ? last(all.slice(all.indexOf(from)).map((w) => w.text).reverse()) : null);
}
/** Whether a message that says yes, the owner's or the bot's question, is about this page (or this file). False: it says no to this one. Null: it is about another. */
type About = (said: string) => boolean | null;
const YES = /^(?:(?:oui|ouais|ok|okay|d'accord|dac|vas[ -]y|go|parfait|super|nickel|bien sur|carrement|volontiers|fais[ -]l[ae]|allez|yes|yep|yeah|sure|perfect|do it|go ahead|please|stp|svp|s'il te plait|merci|thanks|si|dale|vale|claro|por favor|gracias|ja|klar|gerne|genau|bitte|danke|certo|va bene|perfetto|grazie|sim|pode|isso|obrigad[oa]|publie[ -]la|publish it) ?){1,5}$|^(?:好的?|可以|是的?|行|嗯|发布?吧|はい|お願いします|うん|いいよ|نعم|أجل|تمام|हाँ|हां|जी|जी हाँ|ठीक है)$/;
/** What the bot has just asked, when it was whether to put something online and the owner's last word answers it. */
function exchange(turn: Turn): { asked: string; answer: string } | null {
  if (turn.origin === "routine") return null;
  const all = rows.recentMessages(turn.bot.id, turn.bot.generation, 40, turn.thread), at = all.findLastIndex(typedByUser);
  const text = (i: number, role: string) => { const b = all[i]?.body; return b?.kind === "message" && b.role === role ? b.text : ""; };
  // Said since on a call, or in the main chat: that is their last word, and not this one.
  const last = userWordsFor(turn.bot, turn.thread).at(-1);
  if (at < 1 || last?.seq !== all[at].seq || last.at !== all[at].createdAt) return null;
  const asked = sentences(text(at - 1, "assistant")).findLast((s) => /[?？؟]/.test(s));
  return asked && wantsOnline(asked) === true ? { asked, answer: text(at, "user").normalize("NFC") } : null;
}
/** « Oui », « non »: their last word, to the bot that has just asked whether to put this very page (or file) online. */
function answered(turn: Turn, about: About): boolean | null {
  const now = exchange(turn);
  if (!now) return null;
  if (bareNo(now.answer)) return false;
  return (YES.test(normalize(now.answer)) || YES.test(now.answer.replace(/[\s.!。！]+$/u, "").trim())) && about(now.asked) || null;
}
/** Words that name any page, or that one says of any, and so name none. */
const ANY_PAGE = /^(?:pages?|sites?|web|website|webseite|seite|pagina|sitio|sito|index|html|nouvelle?|version|test|ligne|online|internet|publi\p{L}*|priv\p{L}*|liens?|links?|avec|pour|dans|with|from)$/u;
/** The words that name a page: those of its title and of its file, the short ones only in capitals (« CV ») or alone (cv.html). */
function namesOf(page: { title: string; path: string }): string[] {
  const file = page.path.split("/").at(-1)!.replace(/\.html$/, "");
  return [...tokens(`${page.title} ${file}`), ...(page.title.match(/(?<!\p{L})\p{Lu}{2,3}(?!\p{L})/gu) ?? []), ...(file.length < 4 ? [file.toUpperCase()] : [])].filter((w) => /\p{L}/u.test(w) && !ANY_PAGE.test(w));
}
/**
 * A page is spoken of by a word of its name: in the message (« publie la page d'accueil, pas celle des salaires »), else
 * in the owner's last ones (« fais la page du menu » … « publie-la »); what the bot says of a page may only
 * withhold, never give. When nobody names one, a private page is meant only if it is the newest, and never by a word that another page bears too.
 */
const aboutPage = (turn: Turn, input: Record<string, unknown>): About => (text) => {
  const page = pageNamed(turn.bot.id, input.name), hidden = page?.visibility === "private";
  const mine = pages.list(turn.user.id, config.publicUrl).filter((p) => p.botId === turn.bot.id), others = mine.filter((p) => p.token !== page?.token).flatMap(namesOf);
  const its = namesOf(page ?? { title: String(input.title ?? ""), path: String(input.name ?? "") }).filter((w) => !hidden || !others.includes(w));
  const before = rows.recentMessages(turn.bot.id, turn.bot.generation, 12, turn.thread).reverse().map((r) => ({ said: r.body.kind === "message" ? r.body.text : "", typed: typedByUser(r) }));
  let told = false; // the bot spoke last of this very page: that gives nothing, and what it said of others before no longer counts
  for (const { said, typed } of [{ said: text, typed: true }, ...before]) {
    const capitals = /\p{Ll}/u.test(said); // in a message all in capitals, « DE » is no name
    const speaking = (names: string[]) => parts(said).filter((p) => { const words = new Set([...tokens(p), ...(capitals ? p.match(/(?<!\p{L})\p{Lu}{2,3}(?!\p{L})/gu) ?? [] : [])]); return names.some((n) => words.has(n)); });
    if (!typed) {
      if (!hidden || told) continue;
      told = speaking(its).length > 0;
      if (!told && speaking(others).length) return null;
      continue;
    }
    const here = speaking(its);
    if (here.length) return here.some((p) => !saysNoOf(p, its.map((w) => w.toLowerCase()))) || (said === text ? false : null);
    if ((said === text || hidden) && speaking(others).length) return null;
  }
  return !hidden || mine[0]?.token === page!.token || null;
};
/**
 * « Ne la publie pas encore », said earlier and not taken back since: it still holds when the next message only says
 * « refais-la avec un fond bleu ». Asking for a new page starts afresh, and a page already online is not concerned.
 */
function stillNo(turn: Turn): boolean {
  if (turn.origin === "routine") return false;
  for (const { text } of userWordsFor(turn.bot, turn.thread).reverse()) {
    const said = wantsOnline(text);
    if (said !== null) return !said;
    if (makesPage(text) && !THE_PAGE.test(normalize(text))) return false;
  }
  return false;
}
/** The page spoken of before (« refais la page », « remake it »), and not a new one. */
const THE_PAGE = /(?:^| )(?:refai|refaire|refont|remake|redo|rehaz|rehacer|rifai|rifare|refaz|refaca|uberarbeit)|(?:^| )(?:la|le|cette|ce|the|this|that|die|das|diese|esta|este|questa|questo|il|el|a|o|essa|esse) (?:page|site|website|seite|webseite|pagina|sitio|sito|quiz|formulaire|form)(?: |$)/;
/** Words for a link that others can open, or for a link at all. */
const A_LINK = /(?:^|[^\p{L}])(?:liens?|links?|urls?|enlaces?|collegament[oi])(?=$|[^\p{L}])|链接|リンク|رابط|लिंक/iu;

/** Whether the owner's own words ask for this action. */
function ownerAsked(turn: Turn, call: ToolUseBlock): boolean {
  const words = userWordsFor(turn.bot, turn.thread);
  const quote = String(call.input[QUOTE_ARG] ?? "").trim();
  const cited = quote && findQuote(quote, words) ? quote : "";
  const texts = [...requests(turn), cited].filter((t) => t.trim());
  const input = args(call);
  const asks = (...keys: WordKey[]) => texts.some((t) => says(t, ...keys));
  if (texts.some((t) => t.split(/[^\w]+/).includes(call.name))) return true; // they named the very tool
  // A page changed: they speak of a change, or of a page to make, and it brings no address and no number that is not already in it.
  const brings = () => bringsNew(turn, call);
  const changesPage = () => (asks("edit") || texts.some(makesPage)) && !brings();
  switch (call.name) {
    case "page_publish": {
      // A private page is only for the owner. To show one to others takes words for that, never only « refais la page ».
      if (staysPrivate(turn.bot.id, input)) return true;
      const online = saysOnline(turn, cited, aboutPage(turn, input)), there = pageNamed(turn.bot.id, input.name);
      if (online !== null || there?.visibility === "private") return online === true;
      // One that is online already is changed with the words for a change (page_edit, below); a new one is what they ask to make.
      return there ? changesPage() : texts.some(makesPage);
    }
    case "page_edit": case "artifact_react_update": case "artifact_react_patch": return changesPage() || (saysOnline(turn, cited, aboutPage(turn, input)) === true && !brings());
    case "doc_live_edit": return asks("edit", "make", "note") && (texts.some((t) => targetNamed(String(input.doc ?? "?"), normalize(t))) || !foreign(turn, String(input.replace ?? "")));
    case "group_note_save": case "site_note_save": { const text = String(input.text ?? ""); return (asks("remember", "note") && !foreign(turn, text)) || ownWords(turn, text); }
    case "memory_save": { const text = String(input.text ?? ""); return asks("remember") || (asks("note") && !foreign(turn, text)) || ownWords(turn, text); }
    case "routine_create": return asks("when") && !foreign(turn, String(input.prompt ?? ""));
    case "routine_update": return asks("when", "edit") && !foreign(turn, String(input.prompt ?? ""));
    // Its own instructions and the profile every bot reads: a word for a change, said of the bot or of the owner (« mets à
    // jour le rapport » asks for neither), and nothing in it that came from elsewhere.
    case "self_update": case "profile_update": { const text = newLines(turn, call.name, input); return (asks("edit", "remember", "learn") && texts.some((t) => aboutItself(t, call.name === "profile_update")) && !foreign(turn, text) && !copied(turn, text)) || ownWords(turn, text); }
    // « Donne-moi un lien public vers le rapport », or a file named for something an app has to fetch it for (« anime
    // contrat.png en vidéo »); to have it read (« résume rapport-mars.pdf ») asks for no address.
    case "file_public_link": {
      const file = String(input.path ?? "").split("/").at(-1) ?? "", its = tokens(file.replace(/\.\w+$/, "")).filter((w) => /\p{L}/u.test(w));
      const whole = (t: string) => !!file && t.toLowerCase().includes(file.toLowerCase()), partly = (t: string) => whole(t) || (A_LINK.test(t) && tokens(t).some((w) => its.includes(w)));
      const online = saysOnline(turn, cited, (t) => partly(t) || null);
      return online === true ? texts.some(partly) || partly(exchange(turn)?.asked ?? "") : online === null && texts.some((t) => partly(t) && (A_LINK.test(t) || !says(t, "look")));
    }
    case "contact_details": return asks("send", "fill") || texts.some((t) => targetNamed(String(input.card ?? "?"), normalize(t)));
    // A report steers no one unless it brings an address or a number of its own.
    case "mission_board_post": return !foreign(turn, String(input.text ?? ""));
    case "skill_save": return asks("learn") && !foreign(turn, JSON.stringify(input));
    case "bot_message": case "room_post":
      return answers(turn, call) || texts.some((t) => targetNamed(String(input.bot ?? input.room ?? "?"), normalize(t)));
    case "helper_start": case "task_start": case "helper_message": {
      const text = String(input.goal ?? input.message ?? "");
      return (asks("help") && !foreign(turn, text)) || passesOn(turn, text);
    }
    case "api_send":
      return asks("send", "edit", "make") && targetNamed(String(input.connector ?? "?"), normalize(words.map((w) => w.text).join("\n")));
  }
  const name = turn.remote.get(call.name)?.remoteName ?? call.name;
  return texts.some((t) => ground(name, { ...input, [QUOTE_ARG]: t }, words).status === "ok");
}
