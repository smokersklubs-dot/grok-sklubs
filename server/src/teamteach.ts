import { emit } from "./bus.js";
import { cleanInvisible } from "./agent/memorysave.js";
import { sensitiveCategory } from "./agent/sensitive.js";
import { mentionsKey } from "./projectimport.js";
import { scanSkill } from "./skillscan.js";
import { MAX_SKILL_CHARS } from "./skillsgithub.js";
import { audit, clip, memories, skills, type BotRecord, type UserRecord } from "./store.js";

/**
 * Team access "teach" permission (docs/API-BOT.md, « Enseigner à tes bots »): lets the owner's Claude Code hand a bot
 * knowledge without ever acting as the owner.
 *
 *  - propose_skill: the skill arrives as a DRAFT marked as coming from outside (like an import from GitHub). The bot does
 *    not get it until the owner activates it in the bot's Skills tab; the safety scan runs as for every skill, and a
 *    "danger" finding keeps it blocked until the owner accepts it.
 *  - add_note: the note is stored with status "contested" (shown to the bot as uncertain, used with caution) and
 *    source "import"; the owner confirms, corrects or forgets it in the Memory tab. Sensitive topics and key-like
 *    strings are refused: those only ever come from the owner's own words.
 *
 * Nothing here answers an approval, changes a setting or deletes anything. A grant may add at most TEACH_PER_HOUR items.
 */

export const TEACH_PER_HOUR = 30;
const MAX_NOTE = 500;
const ORIGIN = "Claude Code · équipe";

const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const TEACH_TOOLS = [
  {
    name: "propose_skill",
    description:
      "Propose a skill (a written procedure) to the bot. It is saved as a draft: the bot only gets it once its owner activates it in the bot's Skills tab. Use for know-how the bot should follow again and again.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1, maxLength: 80, description: "Short name of the skill." },
        description: { type: "string", minLength: 1, maxLength: 300, description: "When the bot should use it." },
        text: { type: "string", minLength: 1, maxLength: 19000, description: "The procedure, in Markdown." },
      },
      required: ["name", "description", "text"],
      additionalProperties: false,
    },
    annotations: WRITES,
  },
  {
    name: "add_note",
    description:
      "Add a short fact to the bot's memory. It is marked 'to check': the bot uses it with caution until its owner confirms it in the Memory tab. Never for secrets or personal sensitive topics (refused).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", minLength: 1, maxLength: MAX_NOTE, description: "One fact, in one or two sentences." },
      },
      required: ["text"],
      additionalProperties: false,
    },
    annotations: WRITES,
  },
] as const;

export const isTeachTool = (name: string) => TEACH_TOOLS.some((t) => t.name === name);

const hits = new Map<string, number[]>();
/** True when this grant already added TEACH_PER_HOUR items in the last hour; otherwise counts this one. */
function overLimit(grantId: string, at = Date.now()) {
  const recent = (hits.get(grantId) ?? []).filter((t) => t > at - 3_600_000);
  if (recent.length >= TEACH_PER_HOUR) { hits.set(grantId, recent); return true; }
  recent.push(at);
  hits.set(grantId, recent);
  return false;
}
/** For tests. */
export const resetTeachLimit = () => hits.clear();

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const no = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });
const str = (v: unknown) => (typeof v === "string" ? cleanInvisible(v).trim() : "");

export function callTeachTool(user: UserRecord, grantId: string, bot: BotRecord, name: string, args: Record<string, unknown>) {
  if (name === "propose_skill") {
    const skillName = clip(str(args.name), 80), description = clip(str(args.description), 300), text = str(args.text);
    if (!skillName || !description || !text) return no("name, description and text are required.");
    const day = new Date().toISOString().slice(0, 10);
    const footer = `\n\n---\nProposed by ${ORIGIN} on ${day}. Check it before activating it.`;
    if (text.length + footer.length > MAX_SKILL_CHARS) return no(`The text is too long (at most ${MAX_SKILL_CHARS - footer.length} characters). Split it into several skills.`);
    if (mentionsKey(`${skillName}\n${description}\n${text}`)) return no("The skill contains something that looks like a key or a token. Remove it: secrets go in the vault, never in a skill.");
    if (skills.list(bot.id).some((k) => k.name.toLowerCase() === skillName.toLowerCase())) return no(`The bot already has a skill named "${skillName}". Pick another name; the owner edits existing skills in the app.`);
    if (overLimit(grantId)) return no(`At most ${TEACH_PER_HOUR} skills and notes per hour. Try again later.`);
    const scan = scanSkill({ name: skillName, description, body: text });
    const made = skills.create(bot.id, skillName, description, text + footer, false, { outside: true, draft: true });
    emit(user.id, { type: "memories", botId: bot.id });
    audit(user.id, "channel", `${ORIGIN}: skill "${skillName}" proposed as a draft to ${bot.name}.`, bot.id);
    return ok({
      skill_id: made.id,
      status: "draft",
      safety_check: scan.worst,
      next: "The owner must activate it in the bot's Skills tab before the bot uses it.",
    });
  }
  if (name === "add_note") {
    const text = str(args.text);
    if (!text) return no("text is required.");
    if (text.length > MAX_NOTE) return no(`A note holds at most ${MAX_NOTE} characters. Split it, or propose a skill for longer know-how.`);
    if (mentionsKey(text)) return no("The note looks like it contains a key or a token. Secrets go in the vault, never in memory.");
    if (sensitiveCategory(text)) return no("This note touches a sensitive personal topic. Only the owner can add those, in the app.");
    if (memories.usable(bot.id, 5000).some((m) => m.text.toLowerCase() === text.toLowerCase())) return no("The bot already has this exact note.");
    if (overLimit(grantId)) return no(`At most ${TEACH_PER_HOUR} skills and notes per hour. Try again later.`);
    const note = memories.add(bot.id, text, "import", { status: "contested", quote: ORIGIN });
    emit(user.id, { type: "memories", botId: bot.id });
    audit(user.id, "channel", `${ORIGIN}: note added to ${bot.name}'s memory (to check).`, bot.id);
    return ok({ note_id: note.id, status: "to_check", next: "The bot uses it with caution until the owner confirms it in the Memory tab." });
  }
  return no(`Unknown tool: ${name}.`);
}
