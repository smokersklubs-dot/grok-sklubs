import { claimsReminder, hasReminder } from "./reminderproof.js";
import { rows } from "../store.js";
import { gt } from "./guardtext.js";
import type { Turn } from "./loop.js";
import { announcesWork } from "./claims.js";

/**
 * L21 — "I'll do it" is not "it is done". A turn that ends on a promise or on "shall I go on?" without calling any tool
 * (« je m'en occupe », « je continue ? », "I'll fetch the rest") is sent back to do the work, at most MAX_PROMISE_NUDGES
 * times; after that the turn ends with an honest notice instead of being counted as a success. Same for a routine whose
 * only words are a waiting line. Idea from the CopilotKit / OpenClaw audits (behaviour only, our own code).
 *
 * Only the end of the reply is looked at (its last ~260 characters): a full report that says "I'll explain below" earlier
 * is not a promise. A turn that waits for the user on purpose (ask_user, a card) or a goal round is left alone.
 */
export const MAX_PROMISE_NUDGES = 2;

const PATTERNS: RegExp[] = [
  // French
  /\bje\s+(?:vais\s+)?(?:relire|consulter|identifier|rep[ée]rer|rechercher|tester|ouvrir|comparer|terminer|finaliser|reprendre)\s+(?:le|la|les|ce|cette|ces|des|du|un|une|mes|tes|vos|mon|ton|votre|[çc]a)\b/i,
  /\bje\s+m['’](en|y)\s+(occupe|charge|mets|attaque)\b/i,
  /\bje\s+(vais|m['’]en vais)\s+(m['’]en\s+occuper|le\s+faire|la\s+faire|les\s+faire|faire|chercher|regarder|vérifier|verifier|lancer|récupérer|recuperer|continuer|préparer|preparer|envoyer|creuser|analyser|rédiger|rediger|commencer)\b/i,
  /\bje\s+(continue|poursuis|reprends|lance|m['’]y\s+remets)\s*(\?|…|\.\.\.)/i,
  /\b(tu\s+veux|voulez-vous|veux-tu)\s+(que\s+je\s+)?(continue|poursuive|continuer|poursuivre|lance|aille plus loin)/i,
  /\b(on|je)\s+(continue|y\s+va)\s*\?/i,
  /\b(je\s+reviens\s+(vers\s+toi|vers\s+vous|avec)|je\s+te\s+tiens\s+au\s+courant|un\s+instant|patiente|je\s+regarde\s+ça|je\s+regarde\s+ca)\b/i,
  // English
  /\bI['’]?(ll| will| am going to|'m going to| am about to)\s+(now\s+)?(fetch|get|grab|look|check|do|handle|take care|continue|start|run|go|dig|search|prepare|send|write|work|pull|gather|finish)\b/i,
  /\b(shall|should|can)\s+I\s+(continue|go on|proceed|keep going|start)\b[^.!]*\?/i,
  /\b(want|would you like)\s+me\s+to\s+(continue|go on|proceed|keep going|do (it|that|this))\b[^.!]*\?/i,
  /\b(let me|give me a (moment|minute|sec))\b(?!\s+know)/i,
  /\b(working on it|on it!|stand by|hang tight|I['’]ll get back to you|I['’]ll report back)\b/i,
  // Spanish, German, Italian, Portuguese, Chinese (I02: the 7 languages of the app, measured by server/eval)
  /\b(voy a|vamos a)\s+(revisar|buscar|mirar|comprobar|verificar|preparar|enviar|hacer|ocuparme|encargarme|continuar|empezar|analizar|redactar|averiguar)/i,
  /(\bme encargo\b|\bme ocupo\b|\bte digo algo\b|\bte aviso\b|\bte mantengo informad[oa]\b|\bdame un momento\b|¿\s*(quieres|quiere|desea)\s+que\s+(contin[uú]e|siga|empiece)|¿\s*(contin[uú]o|sigo)\s*\?)/i,
  /\bich\s+werde\s+(?:\S+\s+){0,5}(prüfen|suchen|nachsehen|anschauen|erledigen|vorbereiten|senden|schicken|weitermachen|anfangen|analysieren|schreiben|kümmern|melden)\b/i,
  /\b(ich kümmere mich( darum| drum)?|ich melde mich|einen moment|bin dran|(soll ich|möchtest du,? dass ich|willst du,? dass ich)\s+(?:\S+\s+){0,3}(weitermachen|fortfahren|weiter|anfangen|starten|loslegen))/i,
  /\b(ti faccio sapere|ti aggiorno|me ne occupo( io)?|un attimo|(vado a|sto per)\s+(controllare|cercare|verificare|preparare|inviare|fare)|(vuoi|desideri)\s+che\s+(continui|proceda|vada avanti|inizi)|(continuo|procedo|vado avanti)\s*\?)/i,
  /\b((vou|irei)\s+(verificar|procurar|ver|checar|preparar|enviar|fazer|continuar|come[cç]ar|analisar|redigir|cuidar)|j[aá] te digo|te aviso|te mantenho informad[oa]|um momento|um instante|deixa comigo|(quer|queres|deseja)\s+que\s+eu\s+(continue|prossiga|comece|siga)|(continuo|prossigo)\s*\?)/i,
  /(要我继续|需要我继续|我继续吗|我接着|我这就|我马上去|我稍后|我会去|稍后回复|稍后告诉|稍后给你|稍等|请稍候)/,
];

/** Whether the end of this reply is a promise to act (or a "shall I go on?") rather than a result. */
export function endsOnPromise(said: string, o: { workedThisTurn?: boolean; reminderVerified?: boolean } = {}): boolean {
  // Quoted words are not the bot's own promise: a reply that quotes a question or a tool's instructions (« Comment on
  // continue ? », "I'll check") is a citation. Quoted spans are taken out before looking.
  // Taken out on the whole reply first, so a quotation that starts before the tail is not cut in half.
  if (!o.reminderVerified && claimsReminder(said)) return true;
  const tail = said.replace(/"[^"\n]{0,400}"|«[^»\n]{0,400}»|“[^”\n]{0,400}”/g, " ").trim().slice(-260);
  if (!tail) return false;
  // The claims check (claims.ts, audit DS-Bot #63) is the same question asked of the reply's last words: "je suis en
  // train d'exporter…" with no tool called is a promise too. One detector for both, no third mechanism.
  // A turn that ran tools may truly say "it is still running" (a background job it just started): the "work in progress"
  // words only count as a promise when no tool ran at all in the turn.
  return PATTERNS.some((p) => p.test(tail)) || (!o.workedThisTurn && announcesWork(tail));
}

const nudges = new WeakMap<object, number>();

/** Work the bot was asked to do (by its owner, a member, the Bot API, a routine, or a bot that waits for the answer). */
function isWork(turn: Pick<Turn, "origin" | "ask" | "goalId" | "waitsUser" | "scheduledWork">): boolean {
  if (turn.goalId || turn.waitsUser) return false;
  return !!turn.ask || !!turn.scheduledWork || ["user", "api", "member", "routine", "resume"].includes(turn.origin ?? "");
}

const NUDGE = "[System: your last reply announced work (or asked whether to go on) but you did not call any tool, so nothing was done. Do the work now with your tools, in this turn — the user asked for it. If you truly cannot do it, say plainly what blocks you and what you need. Do not announce it again.]";

/**
 * Called when a step ended with words and no tool call. Returns the nudge to send back to the model (the turn goes on),
 * or null. After MAX_PROMISE_NUDGES nudges, a notice says plainly that the work was not done, and null is returned.
 */
export function promiseNudge(turn: Turn, said: string): string | null {
  if (!said || !isWork(turn)) return null;
  const reminder = claimsReminder(said);
  const reminderVerified = reminder && hasReminder(turn, said);
  if (!endsOnPromise(said, { workedThisTurn: (turn.toolsRun ?? 0) > 0, reminderVerified })) return null;
  const n = nudges.get(turn) ?? 0;
  if (n < MAX_PROMISE_NUDGES) {
    nudges.set(turn, n + 1);
    return reminder && !reminderVerified
      ? "[System: No matching, active reminder was verified in this turn. Do not promise it. Check existing routines and the requested time zone first. Do not duplicate or reschedule a job. Only create a missing timer when explicitly requested and authorized. Otherwise explain what remains unconfirmed.]"
      : NUDGE;
  }
  if (n === MAX_PROMISE_NUDGES) {
    nudges.set(turn, n + 1);
    // Not a success: like a missing report (loop.ts), the run is not "done" and a waiting bot gets no promise as its answer.
    turn.missingReport = true;
    turn.lastText = "";
    rows.append(turn.bot, { kind: "notice", tone: "warn", text: gt(turn.user.locale, "{bot} said it would do it, but did not (asked {n} times to do the work). Nothing is confirmed: ask again, or tell it how to go on.", { bot: turn.bot.name, n: MAX_PROMISE_NUDGES }) }, turn.thread);
  }
  return null;
}
