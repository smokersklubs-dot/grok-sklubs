/**
 * A message handed to a teammate is not a review. Only an answer returned by the live
 * wait can support a review claim: tied to a source that teammate actually read as soon
 * as the claim cites a reference or a number, its own word that it did the check otherwise.
 * An unsupported claim never costs the user the reply: it is kept whole and one line says
 * that the check could not be confirmed.
 * Nothing is added to a bot's memory or persisted with a paused handoff.
 */
import type { ToolUseBlock } from "../llm/index.js";
import { byLocale } from "../lang/index.js";
import { bots } from "../store.js";
import type { AskReceiptScope } from "./ask-receipts.js";
import type { Turn } from "./loop.js";
import type { AskRoute } from "./team.js";
import type { ToolOutput } from "./tools.js";

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'")
  .replace(/[\u200B-\u200F\uFEFF*_`]/g, "").replace(/(?<![\w-])\d{1,3}(?: \d{3})+\b/g, n => n.replaceAll(" ", "")).toLowerCase();
const enDone = "(?:verified|reviewed|checked|validated|confirmed|approved)";
const frDone = "(?:verifie|revu|relu|controle|valide|confirme|approuve)e?s?";
// Only the responder's own completed check counts. A quoted instruction or
// "Vérifie le devis" also contains the folded word "verifie".
const completed = new RegExp(`^(?:(?:i|we)(?:'ve| have)? (?:(?:personally|independently|already) )?${enDone}\\b|(?:j'ai|je l'ai|nous avons) (?:(?:bien|deja) )?${frDone}\\b|${enDone}\\b|${frDone} ?[:.])`);
const done = new RegExp(`\\b(?:${enDone}|${frDone})\\b`);
const doubt = /\b(?:never|not|no|cannot|unable|pending|unconfirmed|incorrect|mismatch|failed|if|whether|when|unless|would|could|should|might|will|must|ne|non|pas|sans|aucun|aucune|jamais|si|lorsque|quand|pourrait|doit|devrait|attente|sous reserve|inexact|erreur|impossible|je doute)\b|n't\b|\bn'|\?/;
// The words a teammate uses to say it did the check itself ("j'ai relu", "I reviewed"), anywhere in its answer.
const didIt = new RegExp(`^(?:and |et |c'est bon |ok )?(?:(?:i|we)(?:'ve| have)? (?:(?:personally|independently|already|just) )?(?:${enDone}|proofread)|(?:j'ai|je l'ai|nous avons) (?:(?:bien|deja|tout|aussi) ){0,2}(?:${frDone}|corrigee?s?))\\b`);
const peer = "(?:reviewer|checker|verifier|teammate|peer|agent|bot|companion|compagnon|collegue|coequipier|relecteur|relectrice|verificateur|controleur|controleuse)";
const claims = (who: string) => [
  new RegExp(`\\b${who} (?:(?:confirms|approves|validates|confirme|valide|approuve)|(?:has |had )?(?:(?:already|independently|also|personally|successfully) )?${enDone}|(?:l'|les )?(?:a|avait) (?:(?:bien|deja|aussi|egalement) )?${frDone})\\b`),
  new RegExp(`\\b(?:${enDone}|${frDone}|effectuee?|faite?) (?:par|by) (?:[a-z']+ ){0,4}${who}\\b`),
];
/** Stands for the name of another bot of the account in a sentence. */
const NAMED = "namedteammate";
const namedClaims = claims(NAMED), anyClaims = claims(`(?:${peer}|${NAMED})`);
const finished = /\b(?:double[- ]check|peer review|independent review|contre[- ]verification|double controle|seconde verification|verification independante|seconde relecture) (?:is |was |has been |est |a ete )?(?:done|passed|complete[d]?|effectuee?|terminee?|faite?|validee?)\b/;
const requested = /\b(?:verify|review|check|confirm|verifi\w*|control\w*|relis|relire|relecture|confirm\w*)\b/;
const approval = /\b(?:approv\w*|approuv\w*|validat\w*|valide\w*)\b/;
const approvalRequest = /\b(?:approve|validate|approuve[rz]?|valide[rz]?)\b/;
const topics: Record<string, string> = {
  devis: "quote", quotation: "quote", facture: "invoice", commande: "order", contrat: "contract",
  tarif: "price", prix: "price", quantite: "quantity", qty: "quantity", qte: "quantity",
  montant: "total", amount: "total", fichier: "file", rapport: "report",
};
const subject = /\b(?:devis|quote|quotation|facture|invoice|commande|order|dossier|document|contrat|contract|tarif|prix|price|quantit[ey]|qte|qty|montant|amount|fichier|file|rapport|report|total)\b/g;
const numeric = /\b[a-z0-9]+(?:-[a-z0-9]+)*(?:[.,]\d+)?\b/g;
const currencies: Record<string, string> = { "€": "eur", euro: "eur", euros: "eur", "$": "usd", "£": "gbp" };
type Facts = { ref: string; fields: Set<string> };
/** `facts`: checked against a source the teammate read. `word`: it says itself that it did the check ("approved": that it approved). */
type Review = { facts?: Facts; approved: boolean; word?: "checked" | "approved" };
type Proof = Review & { scope: AskReceiptScope };

// A price of 1 EUR cannot witness "1 unit". A passage with competing quantities
// or multiple references is ambiguous until it can be split into separate records.
function factsOf(s: string): Facts | undefined {
  const fields = new Set((s.match(subject) ?? []).map(t => topics[t] ?? t));
  let ref = "", quantity = "";
  for (const match of s.matchAll(numeric)) {
    if (!/\d/.test(match[0])) continue;
    const before = s.slice(Math.max(0, match.index - 44), match.index).trimEnd();
    const value = (/[-−]$/.test(before) ? "-" : "") + match[0].replace(",", ".");
    const after = s.slice(match.index + match[0].length, match.index + match[0].length + 24).trimStart();
    const money = /^(€|\$|£|(?:euros?|eur|usd|gbp)\b)/.exec(after)?.[1] ??
      /([€$£]|\b(?:eur|usd|gbp))$/.exec(before)?.[1];
    if (money) {
      const role = /\b(?:montant|total|amount)(?: (?:de|of|is|est))?[\s:=€$£]*$/.test(before) ? "total" :
        /\b(?:(?:unit )?price|tarif|prix(?: unitaire)?)(?: (?:de|of|is|est))?[\s:=€$£]*$/.test(before) ? "price" : "money";
      fields.add(role + ":" + (currencies[money] ?? money) + ":" + value);
    } else if (/^(?:unite?s?|pieces?|exemplaires?|articles?|pcs?)\b/.test(after) ||
             /\b(?:quantit[ey]|qte|qty)(?: (?:de|of|is|est|confirmed|confirmee))?[\s:=]*$/.test(before)) {
      if (quantity && quantity !== value) return;
      quantity = value;
      fields.add("quantity"); fields.add("quantity:" + value);
    } else if (/[a-z]/.test(value) || /\b(?:devis|quote|quotation|facture|invoice|commande|order|reference|ref)\s*(?:n[°o]|#|:)?\s*$/.test(before)) {
      if (ref && ref !== value) return;
      ref = value;
    } else fields.add("number:" + value);
  }
  return ref ? { ref, fields } : undefined;
}
function supports(source: Facts, claim: Facts): boolean {
  return source.ref === claim.ref && [...claim.fields].every(f => source.fields.has(f));
}

const sources = new WeakMap<AskRoute | Turn, Facts[]>();
// Only typed fields tied to one document are kept for the current turn. They never enter a
// global or shared memory. An unrelated old document cannot validate a new number.
const transaction = /\b(?:quote|quotation|devis|invoice|facture|order|commande)\b/;
const detail = /\b(?:qty|quantity|quantite|qte|unit[e]?s?|pieces?|exemplaires?|articles?|pcs?|total|montant|prix|tarif|price|eur|usd|gbp)\b|[€$£]/;
export function contradictsRead(turn: Turn, proposal: string) {
  const reads = sources.get(turn);
  if (!reads?.length) return false;
  const line = fold(proposal);
  if (!transaction.test(line) || !detail.test(line) || !/\d/.test(line)) return false;
  const fact = factsOf(line);
  if (!fact) return true;
  const relevant = reads.filter(r => r.ref === fact.ref);
  return !relevant.length || !relevant.every(entry => supports(entry, fact));
}
const offered = new WeakMap<AskReceiptScope, Review>();
const reviews = new WeakMap<Turn, Proof[]>();

/** The teammate's own word that it did the check. Orders, questions, promises and refusals do not start this way. */
function ownWord(reply: string): Review["word"] {
  const did = reply.split(/(?<=[.!?;:\n])\s*|,\s+|\s[-–—]\s/).flatMap(part => part.includes("?") ? [] : didIt.exec(part.trim()) ?? []);
  if (!did.length) return;
  return approval.test(did.join(" ")) && !doubt.test(reply) ? "approved" : "checked";
}

/** Called only at the live reply boundary in settleAsk. Never disclose a token from
 * a teammate's source that was not in their scrubbed answer. */
export function bindReviewAnswer(route: AskRoute, scope: AskReceiptScope, answer: string) {
  if (route.id !== scope.askId || route.fromId !== scope.askerId || route.toId !== scope.responderId) return;
  const reply = fold(answer);
  const word = ownWord(reply);
  const action = completed.exec(reply.trim());
  const facts = action && !doubt.test(reply) ? factsOf(reply) : undefined;
  // Do not pick the convenient version of conflicting records for the same item.
  const relevant = facts ? (sources.get(route) ?? []).filter(r => r.ref === facts.ref) : [];
  if (facts && action && relevant.length && relevant.every(read => supports(read, facts)))
    offered.set(scope, { facts, approved: approval.test(action[0]), word });
  else if (word) offered.set(scope, { approved: false, word });
}

/** Require one coherent passage. Never combine a reference from one document
 * with a price from a second result or with the model's own command arguments. */
export function recordPeerReview(turn: Turn, call: ToolUseBlock, out: ToolOutput) {
  const read = ["docs_search", "web_fetch", "browser_open", "browser_read", "page_read", "reach_read", "file_read"].includes(call.name);
  if (call.name === "bot_message") turn.askedPeer = true; // answered or not: "the reviewer" may then mean that teammate
  // afterTool also serves partial contexts. Proof requires a live turn on both sides.
  if ((!read && call.name !== "bot_message") || out.isError || turn.signal?.aborted !== false) return;
  if (read && turn.builtin?.has(call.name) && typeof out.content === "string" && out.summary !== "0 passages") {
    const reads = sources.get(turn) ?? [];
    for (const part of out.content.slice(0, 40_000).split("\n\n---\n\n")) {
      // "passage 1/1", versions and validity dates are metadata, never quantities.
      const body = call.name === "docs_search" ? part.slice(part.indexOf("\n") + 1)
        .replace(/\n\n\(\d+ matching document\(s\) skipped:[\s\S]*$/, "") : part;
      const passage = fold(body);
      const single = factsOf(passage);
      if (single) reads.push(single);
      else for (const record of passage.split(/\n+|(?<=[.!?;])\s+/)) {
        const facts = factsOf(record);
        if (facts) reads.push(facts);
      }
    }
    const recent = reads.slice(-10);
    sources.set(turn, recent);
    if (turn.ask) sources.set(turn.ask, recent);
  }
  const scope = out.askReceipt;
  if (call.name !== "bot_message" || call.input.wait !== true || !scope || scope.userId !== turn.user.id ||
      scope.askerId !== turn.bot.id || scope.askerGeneration !== turn.generation || scope.responderId === turn.bot.id) return;
  const answer = offered.get(scope);
  if (!answer) return;
  offered.delete(scope);
  const target = bots.owned(scope.userId, scope.responderId);
  const message = fold(String(call.input.message ?? ""));
  if (!target || target.generation !== scope.responderGeneration || fold(target.name) !== fold(String(call.input.bot ?? "").trim()) ||
      (!requested.test(message) && !approvalRequest.test(message))) return;
  const request = /\b(?:not|never|ne|pas|sans)\b|n't\b/.test(message) ? undefined : factsOf(message);
  const facts = request && answer.facts && supports(answer.facts, request) ? answer.facts : undefined;
  // The text to review rides in the message and may hold any word: only the order itself must not be negative.
  const order = (requested.exec(message) ?? approvalRequest.exec(message))!;
  const word = /(?:\b(?:not|never|ne|sans|without)\b|n't\b)[^.!?:;,\n]{0,30}$/.test(message.slice(0, order.index)) ? undefined : answer.word;
  if (!facts && !word) return;
  const mayApprove = approvalRequest.test(message);
  reviews.set(turn, [...(reviews.get(turn) ?? []), { scope, facts, approved: answer.approved && mayApprove, word: word === "approved" && !mayApprove ? "checked" : word }]);
}

// Added under the reply, never instead of it.
const unresolved = {
  en: "Note: the check by another companion could not be confirmed.",
  fr: "À noter : la vérification par un autre compagnon n’a pas pu être confirmée.",
  es: "Nota: no se ha podido confirmar la verificación por otro compañero.",
  de: "Hinweis: Die Prüfung durch einen anderen Begleiter konnte nicht bestätigt werden.",
  it: "Nota: non è stato possibile confermare la verifica da parte di un altro assistente.",
  pt: "Nota: não foi possível confirmar a verificação por outro assistente.",
  zh: "注意：未能确认另一位助手是否已核实。",
  ja: "注：別のアシスタントによる確認の有無は確かめられませんでした。",
  ar: "ملاحظة: تعذّر تأكيد المراجعة من مساعد آخر.",
  hi: "ध्यान दें: दूसरे सहायक द्वारा जाँच की पुष्टि नहीं हो सकी।",
};

/** Conservative French and English claim check: the line to add under the reply, or "".
 * A sentence that names another bot of the account counts in every turn. "The reviewer", "my colleague"
 * or "an agent" may be anyone in a mail or a report: they count only when this turn wrote to a teammate.
 * Requesting a review, reporting a pending check or quoting a code sample is not a claim. */
export function peerReplyNote(turn: Turn, text: string): string {
  if (!text || !turn.user || !turn.bot) return "";
  const prose = fold(text.replace(/(?:```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$))/g, " ")).replace(/\s+/g, " ")
    // Keep an immediately following labeled value bound to the review claim.
    .replace(/[.;]\s*(?=(?:quantit[ey]|qte|qty|prix|price|montant|amount|total|reference)\b)/g, ", ");
  if (!done.test(prose) && !finished.test(prose) && !anyClaims[1].test(prose) && !/\b(?:confirms|approves|validates)\b/.test(prose)) return "";
  const names = bots.list(turn.user.id).filter(b => b.id !== turn.bot.id && b.kind === "agent");
  for (const sentence of prose.split(/(?<=[!?;])|(?<!\d)\.|\.(?!\d)|\b(?:mais|but|however|pourtant)\b/)) {
    if (sentence.includes("?")) continue;
    const words = " " + sentence.replace(/[^\p{L}\p{N}'-]+/gu, " ") + " ";
    const named = names.filter(b => words.includes(" " + fold(b.name) + " "));
    let labeled = words;
    for (const b of named) labeled = labeled.replaceAll(" " + fold(b.name) + " ", ` ${NAMED} `);
    const [active, passive] = turn.askedPeer ? anyClaims : namedClaims;
    const claim = (turn.askedPeer || named.length ? finished.exec(words) : null) ?? active.exec(labeled) ?? passive.exec(labeled);
    if (!claim || doubt.test(claim.input.slice(0, claim.index))) continue;
    const asserted = factsOf(sentence);
    const ok = turn.signal?.aborted === false && reviews.get(turn)?.some(({ scope, facts, approved, word }) => {
      const live = names.find(b => b.id === scope.responderId && b.generation === scope.responderGeneration);
      if (!live || !named.every(b => b.id === live.id)) return false;
      if (asserted) return !!facts && supports(facts, asserted) && (approved || !approval.test(sentence));
      return !!word && !/\d/.test(sentence) && (word === "approved" || !approval.test(sentence));
    });
    if (!ok) return byLocale(turn.user.locale, unresolved);
  }
  return "";
}
