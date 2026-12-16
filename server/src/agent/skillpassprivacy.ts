import type { Row } from "../shared.js";
import { bots, rows, settings, type BotRecord } from "../store.js";
import { typedByUser } from "./grounding.js";
import { memoryKeep } from "./memorykeep.js";
import { memoryPrefs } from "./memoryprefs.js";

/** A bounded, persisted source; free-form text is never sufficient provenance for learning. */
export interface SkillWorkSource { botId: string; generation: number; thread: number; firstSeq: number; lastSeq: number }
export interface WorkSummary { request: string; calls: string[]; toolsRun: number; source: SkillWorkSource }
const MAX_WORK_ROWS = 500;
const toolName = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,159}$/;

export function skillLearningAllowed(bot: BotRecord): boolean {
  const current = bots.owned(bot.userId, bot.id);
  return !!current && current.generation === bot.generation && current.kind === "agent" && !current.parentId
    && !current.hidden && settings.memory(current.userId).autoCapture && !memoryPrefs.noLearn(current.id);
}

/** Same owner/voice provenance as memory capture, also excluding deleted/superseded and outside-bearing messages. */
export function skillRequestAllowed(row: Row): boolean {
  const body = row.body;
  return typedByUser(row) && body.kind === "message" && !!body.text.trim() && body.text.length <= 4000
    && !body.deleted && !body.editedTo && !body.attachments?.length && !body.sources?.length
    && !memoryKeep.skipped(row.botId, row.generation, row.seq);
}

/** A private or excluded thread anchor must not become an owner learning source through one of its replies. */
export function skillThreadAllowed(botId: string, generation: number, thread: number): boolean {
  if (!thread) return true;
  const parent = rows.get(botId, generation, thread);
  return !!parent && !parent.thread && skillRequestAllowed(parent);
}

/** Re-read source rows before asking and before posting: privacy changes during a pass invalidate its result. */
export function readSkillWork(bot: BotRecord, source: SkillWorkSource | undefined): WorkSummary | null {
  if (!source || !skillLearningAllowed(bot) || source.botId !== bot.id || source.generation !== bot.generation
    || ![source.thread, source.firstSeq, source.lastSeq].every(Number.isSafeInteger)
    || source.thread < 0 || source.firstSeq < 1 || source.lastSeq < source.firstSeq
    || source.lastSeq >= Number.MAX_SAFE_INTEGER || !skillThreadAllowed(bot.id, bot.generation, source.thread)) return null;
  const list = rows.list(bot.id, bot.generation, MAX_WORK_ROWS, source.lastSeq + 1, source.thread)
    .filter(row => row.seq >= source.firstSeq);
  if (list[0]?.seq !== source.firstSeq || list.at(-1)?.seq !== source.lastSeq || !skillRequestAllowed(list[0])) return null;
  const requests: string[] = [], calls: string[] = [];
  for (const row of list) {
    const body = row.body;
    if (body.kind === "message" && body.role === "user") {
      // Reject the whole work span: dropping an excluded steering message would retain its derived actions.
      if (!skillRequestAllowed(row)) return null;
      requests.push(body.text);
    } else if (body.kind === "step" && body.status === "done" && toolName.test(body.tool)) {
      // Arguments, labels, grants and results may quote excluded/private material from earlier context.
      calls.push(body.tool);
    } else if (body.kind === "event" && ["routine", "bot", "task", "reset"].includes(body.event)) {
      return null; // No reliable ownership of actions across an autonomous-work boundary.
    }
  }
  return { request: requests.join("\n\n"), calls, toolsRun: calls.length, source: { ...source } };
}

/** Match one persisted request (or an owner burst) exactly; ambiguous/unrecorded triggers do not teach anything. */
export function automaticSkillWork(bot: BotRecord, request: string, thread: number): WorkSummary | null {
  if (!skillLearningAllowed(bot) || !request.trim()) return null;
  const list = rows.list(bot.id, bot.generation, MAX_WORK_ROWS, undefined, thread);
  const matches: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const first = list[i].body;
    if (first.kind !== "message" || first.role !== "user") continue;
    let text = "";
    for (let j = i; j < list.length; j++) {
      const body = list[j].body;
      if (body.kind === "step" || (body.kind === "message" && body.role === "assistant")
        || (body.kind === "event" && ["routine", "bot", "task", "reset"].includes(body.event))) break;
      if (body.kind !== "message") continue;
      text += `${text ? "\n\n" : ""}${body.text}`;
      if (text === request) { matches.push(list[i].seq); break; }
      if (!request.startsWith(`${text}\n\n`)) break;
    }
  }
  if (matches.length !== 1 || !list.length) return null;
  return readSkillWork(bot, { botId: bot.id, generation: bot.generation, thread,
    firstSeq: matches[0], lastSeq: list.at(-1)!.seq });
}

/** Latest eligible completed work in the main chat; never mix the actions of successive requests. */
export function latestSkillWork(bot: BotRecord): WorkSummary | null {
  if (!skillLearningAllowed(bot)) return null;
  const list = rows.list(bot.id, bot.generation, MAX_WORK_ROWS);
  let end = list.length;
  for (let i = list.length - 1; i >= 0; i--) {
    const body = list[i].body;
    if (body.kind !== "message" || body.role !== "user") continue;
    // Do not silently search behind someone else's or an explicitly excluded latest request.
    if (!skillRequestAllowed(list[i])) return null;
    const work = readSkillWork(bot, { botId: bot.id, generation: bot.generation, thread: 0,
      firstSeq: list[i].seq, lastSeq: list[end - 1].seq });
    if (!work) return null;
    if (work.calls.length >= 3) return work;
    end = i;
  }
  return null;
}
