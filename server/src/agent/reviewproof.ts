/**
 * A message handed to a teammate is not a review. Only an answer returned by the live
 * wait, tied to a source that teammate actually read, can support a review claim.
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
const peer = "(?:reviewer|checker|verifier|teammate|peer|agent|bot|companion|compagnon|collegue|coequipier|relecteur|relectrice|verificateur|controleur|controleuse)";
const active = new RegExp(`\\b${peer} (?:(?:confirms|approves|validates|confirme|valide|approuve)|(?:has |had )?(?:(?:already|independently|also|personally|successfully) )?${enDone}|(?:l'|les )?(?:a|avait) (?:(?:bien|deja|aussi|egalement) )?${frDone})\\b`);
const passive = new RegExp(`\\b(?:${enDone}|${frDone}|effectuee?|faite?) (?:par|by) (?:[a-z']+ ){0,4}${peer}\\b`);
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
type Review = { facts: Facts; approved: boolean };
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

/** Called only at the live reply boundary in settleAsk. Never disclose a token from
 * a teammate's source that was not in their scrubbed answer. */
export function bindReviewAnswer(route: AskRoute, scope: AskReceiptScope, answer: string) {
  const reads = sources.get(route);
  if (!reads || route.id !== scope.askId || route.fromId !== scope.askerId || route.toId !== scope.responderId) return;
  const reply = fold(answer);
  const action = completed.exec(reply.trim());
  if (!action || doubt.test(reply)) return;
  const facts = factsOf(reply);
  if (!facts) return;
  // Do not pick the convenient version of conflicting records for the same item.
  const relevant = reads.filter(r => r.ref === facts.ref);
  if (relevant.length && relevant.every(read => supports(read, facts)))
    offered.set(scope, { facts, approved: approval.test(action[0]) });
}

/** Require one coherent passage. Never combine a reference from one document
 * with a price from a second result or with the model's own command arguments. */
export function recordPeerReview(turn: Turn, call: ToolUseBlock, out: ToolOutput) {
  const read = ["docs_search", "web_fetch", "browser_open", "browser_read", "page_read", "reach_read", "file_read"].includes(call.name);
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
      (!requested.test(message) && !approvalRequest.test(message)) || /\b(?:not|never|ne|pas|sans)\b|n't\b/.test(message)) return;
  const request = factsOf(message);
  if (!request || !supports(answer.facts, request)) return;
  const approved = answer.approved && approvalRequest.test(message);
  reviews.set(turn, [...(reviews.get(turn) ?? []), { scope, facts: answer.facts, approved }]);
}

const unresolved = {
  en: "I can’t confirm that another companion checked this result.",
  fr: "Je ne peux pas confirmer qu’un autre compagnon a vérifié ce résultat.",
  es: "No puedo confirmar que otro compañero haya verificado este resultado.",
  de: "Ich kann nicht bestätigen, dass ein anderer Begleiter dieses Ergebnis geprüft hat.",
  it: "Non posso confermare che un altro assistente abbia verificato questo risultato.",
  pt: "Não posso confirmar que outro assistente tenha verificado este resultado.",
  zh: "我无法确认另一位助手是否已核实这一结果。",
  ja: "別のアシスタントがこの結果を確認したかどうかは不明です。",
  ar: "لا يمكنني تأكيد أن مساعدًا آخر راجع هذه النتيجة.",
  hi: "मैं पुष्टि नहीं कर सकता कि दूसरे सहायक ने इस परिणाम की जाँच की है।",
};

/** Conservative French and English claim check. A reply is never rewritten merely
 * because it requests a review, reports a pending check or quotes a code sample. */
export function checkedPeerReply(turn: Turn, text: string): string {
  if (!text || !turn.user || !turn.bot) return text;
  const prose = fold(text.replace(/(?:```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$))/g, " ")).replace(/\s+/g, " ")
    // Keep an immediately following labeled value bound to the review claim.
    .replace(/[.;]\s*(?=(?:quantit[ey]|qte|qty|prix|price|montant|amount|total|reference)\b)/g, ", ");
  if (!done.test(prose) && !finished.test(prose) && !passive.test(prose) && !/\b(?:confirms|approves|validates)\b/.test(prose)) return text;
  const names = bots.list(turn.user.id).filter(b => b.id !== turn.bot.id && b.kind === "agent");
  for (const sentence of prose.split(/(?<=[!?;])|(?<!\d)\.|\.(?!\d)|\b(?:mais|but|however|pourtant)\b/)) {
    if (sentence.includes("?")) continue;
    const words = " " + sentence.replace(/[^\p{L}\p{N}'-]+/gu, " ") + " ";
    const named = names.filter(b => words.includes(" " + fold(b.name) + " "));
    let labeled = words;
    for (const b of named) labeled = labeled.replaceAll(" " + fold(b.name) + " ", " reviewer ");
    const claim = finished.exec(words) ?? active.exec(labeled) ?? passive.exec(labeled);
    if (!claim || doubt.test(claim.input.slice(0, claim.index))) continue;
    const asserted = factsOf(sentence);
    const ok = asserted && turn.signal?.aborted === false && reviews.get(turn)?.some(({ scope, facts, approved }) => {
      const live = names.find(b => b.id === scope.responderId && b.generation === scope.responderGeneration);
      return live && named.every(b => b.id === live.id) && supports(facts, asserted) &&
        (approved || !approval.test(sentence));
    });
    if (!ok) return byLocale(turn.user.locale, unresolved);
  }
  return text;
}
