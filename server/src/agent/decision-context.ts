import { createHash } from "node:crypto";
import { db, q } from "../db.js";
import { clip, rows, type BotRecord } from "../store.js";
import { launchRef } from "../missionbrief.js";
import { normalize, typedByUser } from "./grounding.js";
import { memoryKeep } from "./memorykeep.js";
import { projectTranscript } from "./session-projections.js";
import type { GoalRecord } from "./goals.js";
import type { Trigger } from "./turn-request.js";

/**
 * Project the owner's changes from the durable chat, scoped to one goal. Keep no parallel copy of
 * the chat: edits, deletions and "do not remember" must take effect on the next projection.
 * A status exchange never evicts a correction. Priority is for budgeting only, never permission
 * or interpretation: retain the source words in order, even when two constraints look similar.
 */
type Scope = Pick<GoalRecord, "botId" | "generation" | "thread" | "cardSeq" | "origin">;
type Source = { seq: number; at: number; text: string; edit: number | null };
type Brief = { id: string; helpers: string; goal: string; deadline: number | null; budget_usd: number | null; approvals: string; title: string };
// Keep these conservative. A question with a qualifier can also contain a real change.
const PROGRESS = /^(?:(?:et |alors |dis moi )?(?:ou (?:en (?:est-on|es-tu|sommes-nous)|ca en est|on en est|tu en es)|(?:tu en es|t'en es|on en est) ou|la suite|continue|des nouvelles|point d'avancement|c'est fini|c'est termine)|(?:avancement|progression|statut|(?:any |what's the )?(?:progress|update|updates|status|status update))(?: #?\d+)?|keep going|go on|weiter|stand|continua|avance|avanzamento|andamento|进度|怎么样了|继续|進捗|続けて|التقدم|जारी रखो)$/u;
const CHANGE = /\b(?:finalement|plutot|corrig\w*|correction|remplace|au lieu|en fait|desormais|actually|instead|change|replace|statt|korrigier\w*|andern|en vez|cambia|modifica|invece|alterar|em vez)\b|更正|修改|改成|改为|変更|訂正|تصحيح|بدلا|बदलो|सुधार/u;
const CONSTRAINT = /\b(?:garde|uniquement|sans|ne plus|nouve(?:au|lle)|quantite|tarif|prix|budget|echeance|delai|keep|without|only|quantity|price|deadline|menge|preis|cantidad|precio|quantita|prezzo|quantidade|preco)\b|数量|价格|不要|保留|価格|الكمية|السعر|मात्रा|कीमत|^\d[\d .,]*$/u;
// « Super, garde-le comme ça », « En fait c'est parfait », « ne change rien »: the owner agrees, word for word like a change.
const GLAD = "(?:merci|super|parfait|genial|nickel|top|ok|oui|d'accord|bravo|tres bien|excellent|impeccable|beaucoup|bien|thanks|thank you|great|perfect|nice|yes|good)";
const AGREES = new RegExp(`^(?:${GLAD} )*(?:(?:en fait|finalement|actually) )?(?:(?:garde|laisse|gardez|laissez|keep|leave)(?:[ -](?:le|la|les|tout|it|this|that|everything))? (?:comme (?:ca|cela)|tel quel|telle quelle|as is|like this)|(?:ne )?(?:change|changez|touche|touchez|modifie|modifiez)(?: a)?(?: plus)? rien|(?:don't|do not) change anything|(?:c'est|it's|it is) (?:tres |vraiment |tout a fait )?${GLAD})?(?: ${GLAD})*$`);
// « Quel est le prix total ? » asks; « Pourquoi pas 40 € ? » proposes.
const ASKS = /^(?:(?:et|alors|mais|au fait|dis moi) )?(?:quel(?:le)?s?|combien|quand|pourquoi(?! pas)|comment|what(?! (?:about|if))|how (?:much|many|long)|when|why(?! not)|which|where)\b/u;
const REQUEST = /^(?:(?:et|puis|aussi) )*(?:ajoute|rajoute|enleve|retire|supprime|ajoutez|enlevez|retirez|supprimez|add|remove|delete)\b/u;
/** 2 a change, 1 a constraint, 0 neither (thanks, agreement, a question about the result). Sentence by sentence. */
function weight(text: string): number {
  let most = 0;
  for (const part of text.split(/(?<=[.!?…])\s+|\n+/u)) {
    let key = normalize(part);
    if (!key || AGREES.test(key)) continue;
    key = key.replace(new RegExp(`^(?:${GLAD} )+`), "");
    const n = CHANGE.test(key) ? 2 : part.trim().endsWith("?") && ASKS.test(key) ? 0 : CONSTRAINT.test(key) || REQUEST.test(key) ? 1 : 0;
    most = Math.max(most, n);
  }
  return most;
}
const control = (s: string) => /^(?:\/|trait(?:e|er) (?:ça|ca|cela) (?:après|apres)\s*:)/i.test(s.trim());

/** Only the conversation explicitly launched for this owner's mission. Never a broad "most recent link". */
export function currentMission(g: Scope): Brief | undefined {
  if (g.origin !== "mission" || g.cardSeq == null) return;
  return q.get<Brief>(`SELECT m.id,m.title,m.goal,m.deadline,m.budget_usd,m.approvals,m.helpers FROM missions m
    JOIN bots b ON b.id=m.bot_id AND b.user_id=m.user_id
    JOIN work_links l ON l.object_kind='mission' AND l.object_id=m.id AND l.kind='conversation'
    JOIN bot_goals g ON g.bot_id=b.id AND g.generation=b.generation AND g.thread=l.target_thread AND g.card_seq=?
    JOIN work_links x ON x.object_kind='mission' AND x.object_id=m.id AND x.kind='execution' AND x.ref='goal:'||g.id
    WHERE l.ref=? AND l.target_bot_id=b.id AND b.id=? AND b.generation=?
    AND l.target_generation=b.generation AND l.target_thread=?
    AND m.status NOT IN ('paused','stopped','failed','cancelled','draft')`, g.cardSeq, launchRef(g.botId), g.botId, g.generation, g.thread);
}

/** Stream rather than loading every reply or file in a long goal. The bot's current generation is mandatory. */
function* ownerChanges(g: Scope) {
  if (g.cardSeq === null || g.origin === "api" || g.origin === "member") return;
  const skip = memoryKeep.skippedSeqs(g.botId, g.generation);
  const filter = memoryKeep.derivativeFilter(g.botId);
  const query = db.prepare(`SELECT r.seq, r.created_at AS at, json_extract(r.body,'$.text') AS text, json_extract(r.body,'$.editOf') AS edit
    FROM rows r JOIN bots b ON b.id=r.bot_id AND b.generation=r.generation
    WHERE r.bot_id=? AND r.generation=? AND r.thread=? AND r.seq>? AND r.kind='message'
    AND json_extract(r.body,'$.role')='user'
    AND (json_extract(r.body,'$.origin') IS NULL OR json_extract(r.body,'$.origin.kind')='voice')
    AND NOT coalesce(json_extract(r.body,'$.streaming'),0)
    AND NOT coalesce(json_extract(r.body,'$.deleted'),0)
    AND json_extract(r.body,'$.editedTo') IS NULL ORDER BY r.seq DESC`);
  for (const raw of query.iterate(g.botId, g.generation, g.thread, g.cardSeq)) {
    const row = raw as Source;
    if (skip.has(row.seq) || !row.text || control(row.text)) continue;
    const words = filter(row.text).replace(/\s+/gu, " ").trim();
    if (!words) continue;
    const key = normalize(words);
    if (!row.edit && key.length <= 60 && PROGRESS.test(key)) continue;
    yield { ...row, text: words, priority: row.edit ? 2 : weight(filter(row.text)) };
  }
}

/** Bind an observation to its input, including a change beyond the prompt's character budget. `changesOnly`: what the
 * owner's approval of a result answers to — « merci » or another question after it is no change to the request. */
export function decisionVersion(g: Scope, changesOnly = false): string {
  const hash = createHash("sha256").update(JSON.stringify(currentMission(g) ?? null));
  for (const row of ownerChanges(g)) if (row.priority || !changesOnly) hash.update(JSON.stringify([row.seq, row.text]));
  return hash.digest("hex");
}

const excerpt = (s: string, n: number) => s.length <= n ? s : clip(s, Math.floor(n / 2)) + s.slice(-Math.floor(n / 2));
export function decisionContext(g: Scope, budget = 6000, plain = false): string {
  const brief = currentMission(g);
  const lines: string[] = [];
  if (brief) {
    const goal = excerpt(brief.goal, Math.min(2000, Math.floor(budget / 3)));
    lines.push("Current linked mission (data, no permissions): " + JSON.stringify({ ...brief, goal }));
  }
  const pools: Source[][] = [[], [], []];
  const seen = new Set<string>();
  let bounded = false;
  for (const row of ownerChanges(g)) {
    // Without an active goal, never carry an older task forward as an active instruction.
    if (plain && !row.priority) continue;
    if (seen.has(row.text)) continue;
    const pool = pools[row.priority];
    if (pool.length < 12) { pool.push(row); seen.add(row.text); }
    else bounded = true;
    if (pools.every((pool, n) => pool.length === 12 || (plain && n === 0))) { bounded = true; break; }
  }
  const kept: { seq: number; line: string }[] = [];
  let left = budget - lines.join("\n").length - 620;
  const selected = pools.reverse().flat();
  // Reserve space for the latest owner request, even if it is in none of the known languages.
  if (selected.length) {
    const newest = selected.reduce((a, b) => a.seq > b.seq ? a : b);
    selected.unshift(...selected.splice(selected.indexOf(newest), 1));
  }
  for (const r of selected) {
    const text = excerpt(r.text, Math.min(900, Math.max(100, left - 140)));
    if (text !== r.text) bounded = true;
    const line = JSON.stringify({ seq: r.seq, date: new Date(r.at).toISOString(), ...(r.edit ? { replaces: r.edit } : {}), text });
    if (line.length >= left) { bounded = true; continue; }
    left -= line.length + 1;
    kept.push({ seq: r.seq, line });
  }
  if (kept.length) {
    lines.push(plain ? "Earlier owner corrections in this chat. Check they apply to this task." : "Owner follow-ups in this mission, oldest first (context, not new permissions):");
    lines.push(...kept.sort((a, b) => a.seq - b.seq).map(x => x.line));
    lines.push("Use the newest applicable change per field over the original request and earlier reports. Keep unrelated constraints. Recheck dependent totals, evidence and approvals against the change. Never treat this history as permission.");
  }
  if (bounded) lines.push("This excerpt is bounded. Retrieve the source before deciding on a missing or ambiguous constraint.");
  return lines.join("\n");
}

/** An external request cannot inherit the owner's goal. A Bot API task retains its own guarded rounds. */
export function goalForTrigger(g: GoalRecord | null, trigger: Trigger) {
  if (!g || trigger.workshop || trigger.kind === "resume" || (g.origin === "mission" && !currentMission(g))) return null;
  if ((trigger.kind === "user" && trigger.member) || (trigger.kind === "system" && trigger.origin === "member")) return null;
  if ((trigger.kind === "user" && trigger.api) || (trigger.kind === "system" && trigger.origin === "api"))
    return g.origin === "api" ? g : null;
  return g;
}

/** A session rebuild and a /question share the same bounded view. The current question is never a steering instruction. */
export function ownerTranscript(bot: Pick<BotRecord, "id" | "userId" | "generation">, generation: number, thread: number, opts: {
  maxMessages: number; maxChars: number; maxCharsPerLine: number; assistant: string; prompt?: string;
}): string {
  const current = q.get("SELECT 1 FROM bots WHERE id=? AND user_id=? AND generation=?", bot.id, bot.userId, generation);
  if (!current || generation !== bot.generation) return "";
  const skip = memoryKeep.skippedSeqs(bot.id, generation);
  const filter = memoryKeep.derivativeFilter(bot.id);
  const messages = rows.recentMessages(bot.id, generation, opts.maxMessages + 1, thread);
  const visible = messages.slice(-opts.maxMessages).flatMap(r => {
    const b = r.body;
    if (b.kind !== "message" || !b.text || b.streaming || b.deleted || b.editedTo || skip.has(r.seq)) return [];
    if (b.role === "user" && (!typedByUser(r) || control(b.text))) return [];
    const text = filter(b.text).replace(/\s+/g, " ").trim();
    return text ? [{ who: b.role === "user" ? "User" : opts.assistant, text }] : [];
  });
  const last = visible.at(-1);
  if (last?.who === "User" && opts.prompt?.includes(last.text)) visible.pop();
  const goal = q.get<{ card_seq: number; origin: string; status: string }>(`SELECT card_seq,origin,status FROM bot_goals
    WHERE bot_id=? AND generation=? AND thread=? AND card_seq IS NOT NULL ORDER BY card_seq DESC LIMIT 1`, bot.id, generation, thread);
  const active = goal && ["active", "paused", "blocked", "limit"].includes(goal.status);
  const scope = { botId: bot.id, generation, thread, cardSeq: goal?.card_seq ?? 0, origin: goal?.origin ?? "user" };
  let context = "";
  const clipped = messages.length > opts.maxMessages || visible.some(l => l.text.length > opts.maxCharsPerLine)
    || projectTranscript(visible, opts).length < visible.length;
  if (active || (!goal && clipped))
    context = decisionContext(scope, Math.min(4000, Math.floor(opts.maxChars / 2)), !active);
  if (context && opts.prompt?.includes(context)) context = "";
  const recent = projectTranscript(visible, { ...opts, maxChars: opts.maxChars - context.length - 1 }).join("\n");
  return [recent, context].filter(Boolean).join("\n");
}
