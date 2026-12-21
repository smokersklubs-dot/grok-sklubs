import { randomUUID } from "node:crypto";
import { rows, sha256 } from "../store.js";
import { q } from "../db.js";
import { byLocale } from "../lang/index.js";
import type { ToolResultBlock, ToolUseBlock } from "../llm/index.js";
import type { Locale } from "../shared.js";
import type { Turn } from "./loop.js";
import type { ToolOutput } from "./tools.js";
import type { Trigger } from "./turn-request.js";
import { contradictsRead } from "./reviewproof.js";
import { cleanInvisible } from "./memorysave.js";
import { explicitRemember, looksSecret, MEMORY_SECRET_REFUSAL, refusesMemory } from "./sensitive.js";

/** Only data derived from the incoming message. The model cannot opt itself into a direct save. */
export type MemoryRequest = { requested: boolean; apiKey?: string; expected?: string; brief?: boolean };
const asks = /^(?:(?:s['’]il te pla[iî]t|merci de|please)[ ,]+)?(?:m[ée]morise|retiens|garde en m[ée]moire|souviens-toi|remember|memorize|keep in mind|memoriza|recuerda|merke? dir|memorizza|ricorda|lembre)(?![\p{L}\p{N}])|^(?:请)?(?:原样)?记住/iu;
const quote = /^(?<p>[^«»“”„"‘’「」\n]{1,190}?)(?:«([^«»]+)»|“([^“”]+)”|„([^„“]+)“|"([^"]+)"|「([^「」]+)」)[.!。]?$/u;
const ambiguity = /[?？\n]|\b(?:if|unless|until|except|never|instead|si|sauf|mais|avant|jusqu|temporaire|temporary|project|projet|team|équipe|partage|send|envoie|publish|poste|oublie|forget|sans enregistrer|ignore|only if|not|pas|jamais|demain|aujourd|today|tomorrow)\b|(?:如果|项目|团队)/iu;
// No free-form modifiers. A prefix can describe one literal note and a short acknowledgement.
// Unknown verbs, destinations or retention instructions leave the request with the normal agent.
const labels = [
  /^(?:exactement |bien )?(?:(?:cette|la|une) (?:nouvelle )?note(?: fictive)?|ceci|mot pour mot|exactement)?(?:,? sans guillemets)?(?:[.,]? (?:puis |et )?réponds (?:uniquement |seulement )?ok(?: après enregistrement)?)?$/iu,
  /^(?:(?:this|the following)(?: (?:fictional )?note)?)?(?: ?(?:exactly|verbatim))?(?:,? without quotes)?(?:[.,]? (?:and )?(?:answer|reply) (?:only )?ok(?: once saved)?)?$/iu,
  /^(?:esta nota(?: ficticia)?(?: tal cual)?)?(?:,? sin comillas)?(?:[.,]? (?:y )?responde (?:solo )?ok(?: cuando la hayas guardado)?)?$/iu,
  /^(?:diese (?:fiktive )?notiz(?: genau so)?)?(?:,? ohne anführungszeichen)?(?:[.,]? antworte (?:erst nach dem speichern )?(?:nur )?mit ok)?$/iu,
  /^(?:questa nota(?: fittizia)?(?: esattamente come scritta)?)?(?:,? senza virgolette)?(?:[.,]? (?:e )?rispondi (?:solo )?ok(?: dopo averla salvata)?)?$/iu,
  /^(?:esta nota(?: fictícia)?(?: exatamente como está)?)?(?:,? sem aspas)?(?:[.,]? (?:e )?responda (?:apenas )?ok(?: depois de salvar)?)?$/iu,
  /^(?:这条(?:虚构)?笔记)?(?:，?不要加引号)?(?:。?(?:保存后)?只回复 ?ok)?$/iu,
];
const simple = /^(?:que |that |[:：]\s*)(.+)$/iu;
const additional = /[;<>#{}\[\]“”„"«»「」]|[.!。]\s+\p{L}|(?:^|\s)(?:and|or|but|then|also|et|ou|ensuite|puis|après|ne|supprime|réponds|reply|save|delete|call|please|click|clique)(?!\p{L})|https?:|www\./iu;

/** One explicitly delimited fact, never a document, a conditional instruction or model-generated text. */
export function quotedMemory(raw: string): { text: string; brief: boolean } | undefined {
  const request = raw.trim();
  if (request.length > 720 || !asks.test(request) || refusesMemory(request)) return;
  const match = quote.exec(request);
  const rest = request.replace(asks, "").trim();
  const prefix = match ? match[1].replace(asks, "").trim().replace(/[.:。！：!]$/u, "").trim() : "";
  if (prefix && !labels.some(label => label.test(prefix))) return;
  const rawFact = (match ? match.slice(2).find(Boolean) : simple.exec(rest)?.[1])?.trim() ?? "";
  const text = cleanInvisible(rawFact);
  if (!text || text !== rawFact || text.length > 500 || ambiguity.test(text) || looksSecret(text)) return;
  if (!match && (additional.test(text) || !/\p{L}/u.test(text))) return;
  return { text, brief: /(?:\b|回复)OK\b/iu.test(prefix) };
}

export function prepareMemory(turn: Turn, trigger: Trigger, allowDirect: boolean): void {
  if (trigger.kind !== "user" || trigger.member || trigger.workshop || trigger.goal || trigger.skill || trigger.continuation) return;
  const requested = asks.test(trigger.text.trim()) && !refusesMemory(trigger.text);
  if (!requested && !trigger.api) return;
  const note = requested ? quotedMemory(trigger.text) : undefined;
  turn.memoryRequest = { requested, apiKey: trigger.api?.keyId, expected: note && sha256(note.text) };
  if (!requested || !allowDirect || trigger.voice || trigger.channel || trigger.attachments?.length ||
      (turn.tainted && !trigger.api) || !turn.builtin.has("memory_save") || !turn.tools.some(t => t.name === "memory_save")) return;
  if (!note || !maySave(turn)) return;
  turn.memoryRequest.brief = note.brief;
  turn.cpuCommand = { type: "tool_use", id: "note_" + randomUUID(), name: "memory_save", input: { text: note.text } };
}

// The origin stays external. Recheck the key when resuming an approval, never infer authority from its name.
export function maySave(turn: Turn): boolean {
  if (turn.origin !== "api" && !turn.memoryRequest?.apiKey) return true;
  const id = turn.memoryRequest?.apiKey;
  if (!id) return false;
  return !!q.get(`SELECT 1 FROM bot_api_keys WHERE id=? AND bot_id=? AND user_id=? AND revoked_at IS NULL AND json_valid(scopes) AND json_type(scopes)='array'
    AND EXISTS (SELECT 1 FROM json_each(scopes) WHERE value='memory')
    AND EXISTS (SELECT 1 FROM json_each(scopes) WHERE value='write')`, id, turn.bot.id, turn.user.id);
}

interface Proof { project?: string; id: string; call: string; text: string; until: string | null }
const proofs = new WeakMap<object, Proof[]>();
function read(turn: Turn, content: string) {
  const rows = q.all<{id: string; status: string; until_day: string | null}>(`SELECT m.id, m.status, m.until_day
    FROM memories m JOIN bots b ON b.id=m.bot_id WHERE m.bot_id=? AND b.user_id=? AND b.generation=? AND m.text=?
    AND m.status!='archived' AND (m.until_day IS NULL OR m.until_day>=?) LIMIT 2`,
    turn.bot.id, turn.user.id, turn.generation, content, new Date().toISOString().slice(0,10));
  return rows.length === 1 && rows[0].status === "active" ? rows[0] : undefined;
}

function currentProjectNote(turn: Turn, proof: Proof) {
  return !!proof.project && !!q.get('SELECT 1 FROM team_notes n JOIN bot_sections s ON s.id=n.scope_id ' +
    "JOIN bots b ON b.section_id=s.id AND b.user_id=s.user_id WHERE n.scope_kind='section' AND n.status='active' " +
    "AND n.id=? AND n.text=? AND s.id=? AND b.id=? AND b.generation=? AND b.user_id=?",
    proof.id, proof.text, proof.project, turn.bot.id, turn.generation, turn.user.id);
}

/** A matching, unique note must be visible to this bot, under the same id and expiry, when speaking. */
export function recordMemoryProof(scope: object, call: ToolUseBlock, out: ToolOutput) {
  if ((call.name !== "memory_save" && call.name !== "project_memory_save") || out.isError || out.summary === "cancelled" || typeof call.input?.text !== "string") return;
  const turn = scope as Turn;
  if (!turn.bot?.id || !turn.user?.id || !Number.isInteger(turn.generation)) return;
  const text = cleanInvisible(call.input.text);
  if (!text || memoryBlock(turn, call)) return;
  const saved = proofs.get(scope) ?? [];
  if (call.name === "project_memory_save") {
    if (!out.projectNoteId || !turn.bot.sectionId) return;
    const project = { id: out.projectNoteId, project: turn.bot.sectionId, call: call.id, text, until: null };
    if (currentProjectNote(turn, project)) { proofs.set(scope, [...saved, project]); settleCautions(turn); }
    return;
  }
  const row = read(turn, text);
  if (!row || (call.input.until || null) !== row.until_day) return;
  saved.push({ id: row.id, call: call.id, text, until: row.until_day });
  proofs.set(scope, saved);
  settleCautions(turn);
}

/** The replies of a turn shown with the "not confirmed" line. */
const cautioned = new WeakMap<object, { generation: number; seq: number }[]>();
export function cautionShown(turn: Turn, at: { generation: number; seq: number }) { cautioned.set(turn, [...(cautioned.get(turn) ?? []), { generation: at.generation, seq: at.seq }]); }
/** "Saved" is often written in the very message that asks for the save: the line under it goes away once the save is confirmed. */
function settleCautions(turn: Turn) {
  for (const at of cautioned.get(turn) ?? []) {
    const body = rows.get(turn.bot.id, at.generation, at.seq)?.body;
    if (body?.kind !== "message") continue;
    const text = body.text.replace("\n\n" + unconfirmed(turn.user.locale), "");
    if (text === body.text || memoryReplyNote(turn, text)) continue;
    rows.rewrite(turn.bot, at.generation, at.seq, { ...body, text });
    if (turn.lastText === body.text) turn.lastText = text;
  }
}

const values = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+(?:[-.,][\p{L}\p{N}]+)*/gu) ?? []).filter(v => /\p{N}/u.test(v));
export function hasSavedNote(turn: Turn, callId?: string, claim = ""): boolean {
  return (proofs.get(turn) ?? []).some(p => {
    if (callId && p.call !== callId) return false;
    if (turn.memoryRequest?.expected && turn.memoryRequest.expected !== sha256(p.text)) return false;
    const source = new Set(values(p.text));
    if (values(claim).some(v => !source.has(v))) return false;
    if (/\b(?:project|projet|team|shared|partag[ée]e?)\b|équipe|团队|项目/iu.test(claim) && !p.project) return false;
    if (p.project) return !callId && !/\b(?:private|personal|priv[ée]e?|personnelle?)\b/iu.test(claim) && currentProjectNote(turn, p);
    const row = read(turn, p.text);
    return row?.id === p.id && row.until_day === p.until;
  });
}

function unconfirmed(locale: Locale) {
  return byLocale(locale, {
    fr: "Je ne peux pas confirmer l’enregistrement de cette note. Vérifie-la dans Mémoire.",
    en: "I couldn’t confirm that this note was saved. Check it in Memory.",
    es: "No he podido confirmar que se haya guardado la nota. Revísala en Memoria.",
    de: "Ich konnte das Speichern der Notiz nicht bestätigen. Prüfe sie im Gedächtnis.",
    it: "Non posso confermare il salvataggio della nota. Controlla in Memoria.",
    pt: "Não consegui confirmar se a nota foi salva. Confira em Memória.",
    zh: "无法确认笔记是否已保存。请在记忆中查看。",
    ja: "メモの保存を確認できませんでした。メモリで確認してください。",
    ar: "لم أتمكن من تأكيد حفظ الملاحظة. تحقّق منها في الذاكرة.",
    hi: "नोट सहेजे जाने की पुष्टि नहीं हुई। मेमोरी में जाँचें।",
  });
}

export function memoryReceipt(turn: Turn, id: string, results: ToolResultBlock[]): string {
  const locale = turn.user.locale;
  if (results.length !== 1 || results[0].toolUseId !== id || results[0].isError || !hasSavedNote(turn, id)) return unconfirmed(locale);
  if (turn.memoryRequest?.brief) return "OK";
  return byLocale(locale, { fr: "Note enregistrée.", en: "Note saved.", es: "Nota guardada.", de: "Notiz gespeichert.",
    it: "Nota salvata.", pt: "Nota salva.", zh: "笔记已保存。", ja: "メモを保存しました。", ar: "تم حفظ الملاحظة.", hi: "नोट सहेजा गया।" });
}

const saved = /\b(?:j['’]ai (?:bien )?(?:m[ée]moris[ée]|gard[ée] en m[ée]moire|enregistr[ée] (?:la|cette|ta) note)|(?:la |cette )?note (?:a [ée]t[ée] |est )?(?:bien )?(?:enregistr[ée]e|m[ée]moris[ée]e)|i(?:['’]ve| have)? (?:memorized|(?:saved|stored) (?:it|this|that|the note|your note) (?:to|in) (?:my )?memory)|i(?:['’]ll| will) remember (?:that|this)|(?:note )?saved (?:in|to) (?:my )?memory|note saved)(?!\p{L})|已保存笔记/iu;
const stated = /\b(?:j['’]ai (?:bien )?(?:retenu|not[ée]|enregistr[ée])|je l['’]ai (?:bien )?(?:enregistr[ée]e?|retenue?)|i(?:['’]ve| have)? (?:saved|stored|remembered) (?:it|this|that))(?!\p{L})/iu;
/** "Saved in Notion", "enregistrée dans ton Google Drive": the words before what was noted name a place that is not the bot's
 * memory. Not "sur": "ta note sur Paul" is about Paul. A connected app is recognised by its own name either way. */
const place = /(?<!\p{L})(?:[Dd]ans|[Ii]n|[Ii]nto|[Tt]o)\s+(?:(?:le|la|les|ton|ta|votre|mon|ma|my|your|the)\s+|l['’])?(\p{Lu}[\p{L}\p{N}]*)/gu;
const home = /^(?:m[ée]moires?|memory|projets?|projects?|team|[ée]quipe|sklubot|ollobu)$/iu;
function savedElsewhere(turn: Turn, sentence: string): boolean {
  const where = sentence.split(/\s(?:que|that)\s|\squ['’]|:/u)[0];
  if ([...where.matchAll(place)].some(m => !home.test(m[1]))) return true;
  const lower = where.toLowerCase();
  return [...(turn.remote?.values() ?? [])].some(r => r.connectorName.trim().length > 2 && lower.includes(r.connectorName.trim().toLowerCase()));
}
const short = /^(?:ok(?:ay)?|done|saved|remembered|noted|got it|c['’]est (?:bien )?(?:not[ée]|fait|enregistr[ée])|not[ée]|je m['’]en souviendrai|bien re[çc]u|hecho|guardado|gespeichert|fatto|salvato|salvo|已保存|记住了)[.!\s。✅]*$/iu;
/** The line to add under a reply that claims a save nothing confirms, or "". The reply itself is always kept.
 * Only when the user asked to remember something: "the note is saved" in a report or about another app is not about Memory.
 * Asked in passing ("peux-tu retenir…", "n'oublie pas"), only words that can mean nothing else count, not a mere "OK". */
export function memoryReplyNote(turn: Turn, text: string): string {
  if (!text || !turn.user) return "";
  const requested = !!turn.memoryRequest?.requested;
  const words = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|«[^»]*»|"[^"\n]*"|“[^”]*”/gu, " ").trim();
  const claims = words.split(/(?<=[.!?。])\s+/u).filter(sentence =>
    !/[?？]/u.test(sentence) && !/\b(?:no|not|never|if|unable|aucune?|non|jamais|si|pas)\b/iu.test(sentence) &&
    (saved.test(sentence) || (requested && (short.test(sentence) || stated.test(sentence)))) && !savedElsewhere(turn, sentence));
  if (claims.length && !requested && !(turn.origin === "user" && explicitRemember(turn.bot, turn.thread))) return "";
  // The rest of the answer may hold any number: only what is said about the note is compared with it.
  return !claims.length || hasSavedNote(turn, undefined, claims.join(" ")) ? "" : unconfirmed(turn.user.locale);
}

/** In a single response, a model cannot know what its pending reads are going to return. */
export function memoryBlock(turn: Turn, call: ToolUseBlock, unseenRead = false): string | undefined {
  if (call.name !== "memory_save" && call.name !== "project_memory_save") return;
  if (!maySave(turn)) return "This request does not have permission to save notes.";
  if (typeof call.input?.text === "string" && looksSecret(cleanInvisible(call.input.text))) return MEMORY_SECRET_REFUSAL;
  if (turn.memoryRequest?.expected && (call.name !== "memory_save" || typeof call.input?.text !== "string" ||
      sha256(call.input.text) !== turn.memoryRequest.expected || call.input.until))
    return "Only the exact private note requested by the user may be saved.";
  if (unseenRead) return "Read the results first. Check the source before proposing the note in a separate step.";
  if (typeof call.input?.text === "string" && contradictsRead(turn, call.input.text))
    return "The proposed note does not match the document read in this turn. Verify its reference, quantity and amount first.";
  if (typeof call.input?.text === "string" && cleanInvisible(call.input.text).length > 500)
    return "A memory note is 500 characters at most.";
}
