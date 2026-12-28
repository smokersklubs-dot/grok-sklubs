import type { Hono } from "hono";
import { q } from "../db.js";
import { lenientJson } from "../reviewprompt.js";
import { proposalEvidence, evidenceFields } from "../skillevidence.js";
import { bots, clip, rows, settings, skills, type BotRecord } from "../store.js";
import { anonymise } from "./anonymise.js";
import { ask } from "./memory.js";
import { automaticSkillWork, latestSkillWork, readSkillWork, skillLearningAllowed, skillRequestAllowed, skillThreadAllowed, type WorkSummary } from "./skillpassprivacy.js";
import { memoryPrefs } from "./memoryprefs.js";
import type { Trigger } from "./turn-request.js";
import { refusalText } from "../apierrors.js";
export type { WorkSummary } from "./skillpassprivacy.js";

/**
 * COPILOTKIT-OPENBOT l.121–122 / OPENCLAW D4 « apprentissage de compétences en tâche de fond » and « Apprendre maintenant »
 * (our own code). After a person's request that took real work (at least MIN_TOOLS tool calls) and in which the bot did
 * not offer a skill itself, one short side request to the bot's model (memory.ts ask: its cost is written to the usage
 * like any model call) reads the request and the list of actions and says whether the procedure is worth keeping. When it
 * is, the same card as skill_propose is posted — anonymised, with similar requests seen elsewhere and an example request —
 * and NOTHING is saved until the owner accepts it (routes.ts POST /bots/:id/cards/:seq/skill). Never when learning is off
 * (Settings → Memory or « Ne rien retenir »), never from an excluded message or another speaker, never for a helper,
 * at most once a day per bot, never for a name the bot already has. Persisted provenance is rechecked before the model
 * call and before posting. Only tool names are read: their arguments/results may contain excluded conversation content.
 * « Apprendre maintenant » (POST /bots/:id/skills/learn-now, the /apprendre command) runs the same pass on the latest work
 * of the main chat, whatever the day's count.
 */
q.run("CREATE TABLE IF NOT EXISTS skill_pass (bot_id TEXT PRIMARY KEY, at INTEGER NOT NULL)");

export const MIN_TOOLS = 5;
/** The automatic pass after a turn: off since 22/12/2026 (docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md). Kept, with its
 *  privacy rules, for « Apprendre maintenant » and for the tests that switch it on. */
export const skillPassSwitch = { automatic: false };
const DAY = 86_400_000;
const SYSTEM = "You read a finished piece of work by an AI assistant: the person's request and the actions it took. Decide whether the procedure is worth keeping as a reusable skill (a task likely to come back, with several steps on a site or an app, pitfalls or a final check). Answer with JSON only: {\"worth\": false} or {\"worth\": true, \"name\": \"short name\", \"when\": \"when to use it, one line\", \"steps\": \"numbered steps with pitfalls and the final check\", \"example\": \"an example request a person could type to use it\"}. Write in the person's language. Never copy names, addresses, amounts, account numbers or message contents: use placeholders.";

export type PassResult = { proposed: true; name: string } | { proposed: false; reason: "off" | "helper" | "small" | "today" | "not worth" | "known" | "failed" };

export async function proposeSkillFromWork(bot: BotRecord, work: WorkSummary, o: { now?: boolean } = {}): Promise<PassResult> {
  if (bot.parentId || bot.kind !== "agent") return { proposed: false, reason: "helper" };
  if (!skillLearningAllowed(bot)) return { proposed: false, reason: "off" };
  const source = readSkillWork(bot, work?.source);
  if (!source || source.request !== work.request || JSON.stringify(source.calls) !== JSON.stringify(work.calls)) return { proposed: false, reason: "off" };
  if (source.toolsRun < (o.now ? 3 : MIN_TOOLS) || source.calls.length < 3) return { proposed: false, reason: "small" };
  const last = q.get<{ at: number }>("SELECT at FROM skill_pass WHERE bot_id = ?", bot.id)?.at ?? 0;
  if (!o.now && Date.now() - last < DAY) return { proposed: false, reason: "today" };
  q.run("INSERT INTO skill_pass (bot_id, at) VALUES (?, ?) ON CONFLICT(bot_id) DO UPDATE SET at = excluded.at", bot.id, Date.now());
  const owner = bots.owned(bot.userId, bot.id)!;
  const known = [settings.profile(bot.userId).name, ...bots.list(bot.userId).map((b) => b.name)].filter(Boolean) as string[];
  const prompt = `Request: ${clip(anonymise(source.request, known), 1500)}\n\nTools used, in order (arguments and results withheld):\n${source.calls.slice(0, 40).map((c, i) => `${i + 1}. ${c}`).join("\n")}`;
  let answer: any;
  try { answer = lenientJson(await ask(owner, SYSTEM, prompt)); } catch { console.error("[skill pass] model request failed"); return { proposed: false, reason: "failed" }; }
  const current = readSkillWork(bot, source.source);
  if (!current || current.request !== source.request || JSON.stringify(current.calls) !== JSON.stringify(source.calls)) return { proposed: false, reason: "off" };
  if (!answer || answer.worth !== true) return { proposed: false, reason: "not worth" };
  const name = clip(anonymise(String(answer.name ?? "").trim(), known), 80);
  const steps = anonymise(String(answer.steps ?? "").trim(), known).slice(0, 8000);
  const when = clip(anonymise(String(answer.when ?? "").trim(), known), 300);
  const example = clip(anonymise(String(answer.example ?? "").trim(), known), 300);
  if (!name || !steps) return { proposed: false, reason: "not worth" };
  if (skills.list(bot.id).some((s) => s.name.toLowerCase() === name.toLowerCase())) return { proposed: false, reason: "known" };
  const evidence = proposalEvidence(bot.userId, name, when, known, hit => {
    const b = bots.owned(bot.userId, hit.botId);
    const row = b && rows.get(b.id, hit.generation, hit.seq);
    return !!b && !b.hidden && !memoryPrefs.noLearn(b.id) && !!row && skillRequestAllowed(row)
      && skillThreadAllowed(b.id, hit.generation, hit.thread ?? 0);
  });
  rows.append(bot, { kind: "card", card: { type: "skill", name, when, steps, outside: false, status: "pending", ...(example ? { example } : {}), ...evidenceFields(evidence) } }, 0);
  bots.bumpUnread(bot.id);
  return { proposed: true, name };
}

/** Turn end (loop.ts): a person's request that took real work, without a skill offered by the bot itself. Never waits. */
export function maybeProposeSkill(bot: BotRecord, trigger: Trigger, turn: { toolsRun?: number; repeats: Map<string, number>; tainted: boolean; generation?: number; thread?: number; origin?: string }) {
  // No card the owner did not ask for (AGENTS.md, rule 0): the pass runs only from « Apprendre maintenant » (/apprendre).
  if (!skillPassSwitch.automatic) return;
  if (trigger.kind !== "user" || trigger.member || trigger.api || trigger.continuation || turn.tainted
    || (turn.origin !== undefined && turn.origin !== "user") || (turn.toolsRun ?? 0) < MIN_TOOLS
    || (turn.generation !== undefined && turn.generation !== bot.generation)
    || (turn.thread !== undefined && turn.thread !== (trigger.thread ?? 0))) return;
  const calls = [...turn.repeats.keys()];
  if (calls.some((c) => /^(skill_propose|skill_save):/.test(c))) return;
  const work = automaticSkillWork(bot, trigger.text, trigger.thread ?? 0);
  if (!work) return;
  return proposeSkillFromWork(bot, work).catch(() => { console.error("[skill pass] request failed"); });
}

/** The latest work of the main chat, from its rows: the last person's message and the steps after it. */
export function latestWork(bot: BotRecord): WorkSummary | null {
  return latestSkillWork(bot);
}

/** « Apprendre maintenant »: POST /bots/:id/skills/learn-now. */
export function registerSkillPassRoutes(api: Hono<any>) {
  api.post("/bots/:id/skills/learn-now", async (c) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id"));
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: refusalText(c, "That bot does not exist.") }, 404);
    if (!skillLearningAllowed(bot)) return c.json({ proposed: false, reason: "off" });
    const work = latestWork(bot);
    if (!work) return c.json({ proposed: false, reason: "small" });
    return c.json(await proposeSkillFromWork(bot, work, { now: true }));
  });
}
