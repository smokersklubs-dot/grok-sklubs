import type { Hono } from "hono";
import { q } from "../db.js";
import { lenientJson } from "../reviewprompt.js";
import { proposalEvidence, evidenceFields } from "../skillevidence.js";
import { bots, clip, rows, settings, skills, type BotRecord } from "../store.js";
import { anonymise } from "./anonymise.js";
import { ask } from "./memory.js";
import type { Trigger } from "./turn-request.js";

/**
 * COPILOTKIT-OPENBOT l.121–122 / OPENCLAW D4 « apprentissage de compétences en tâche de fond » and « Apprendre maintenant »
 * (our own code). After a person's request that took real work (at least MIN_TOOLS tool calls) and in which the bot did
 * not offer a skill itself, one short side request to the bot's model (memory.ts ask: its cost is written to the usage
 * like any model call) reads the request and the list of actions and says whether the procedure is worth keeping. When it
 * is, the same card as skill_propose is posted — anonymised, with similar requests seen elsewhere and an example request —
 * and NOTHING is saved until the owner accepts it (routes.ts POST /bots/:id/cards/:seq/skill). Never when learning is off
 * (Settings → Memory), never for a helper, at most once a day per bot, never for a name the bot already has.
 * « Apprendre maintenant » (POST /bots/:id/skills/learn-now, the /apprendre command) runs the same pass on the latest work
 * of the main chat, whatever the day's count.
 */
q.run("CREATE TABLE IF NOT EXISTS skill_pass (bot_id TEXT PRIMARY KEY, at INTEGER NOT NULL)");

export const MIN_TOOLS = 5;
const DAY = 86_400_000;
const SYSTEM = "You read a finished piece of work by an AI assistant: the person's request and the actions it took. Decide whether the procedure is worth keeping as a reusable skill (a task likely to come back, with several steps on a site or an app, pitfalls or a final check). Answer with JSON only: {\"worth\": false} or {\"worth\": true, \"name\": \"short name\", \"when\": \"when to use it, one line\", \"steps\": \"numbered steps with pitfalls and the final check\", \"example\": \"an example request a person could type to use it\"}. Write in the person's language. Never copy names, addresses, amounts, account numbers or message contents: use placeholders.";

export interface WorkSummary { request: string; calls: string[]; toolsRun: number }
export type PassResult = { proposed: true; name: string } | { proposed: false; reason: "off" | "helper" | "small" | "today" | "not worth" | "known" | "failed" };

export async function proposeSkillFromWork(bot: BotRecord, work: WorkSummary, o: { now?: boolean } = {}): Promise<PassResult> {
  if (!settings.memory(bot.userId).autoCapture) return { proposed: false, reason: "off" };
  if (bot.parentId || bot.kind !== "agent") return { proposed: false, reason: "helper" };
  if (work.toolsRun < MIN_TOOLS || work.calls.length < 3) return { proposed: false, reason: "small" };
  const last = q.get<{ at: number }>("SELECT at FROM skill_pass WHERE bot_id = ?", bot.id)?.at ?? 0;
  if (!o.now && Date.now() - last < DAY) return { proposed: false, reason: "today" };
  q.run("INSERT INTO skill_pass (bot_id, at) VALUES (?, ?) ON CONFLICT(bot_id) DO UPDATE SET at = excluded.at", bot.id, Date.now());
  const owner = bots.byId(bot.id);
  const known = [settings.profile(bot.userId).name, ...bots.list(bot.userId).map((b) => b.name)].filter(Boolean) as string[];
  const prompt = `Request: ${clip(anonymise(work.request, known), 1500)}\n\nActions, in order:\n${work.calls.slice(0, 40).map((c, i) => `${i + 1}. ${clip(c, 200)}`).join("\n")}`;
  let answer: any;
  try { answer = lenientJson(await ask(owner ?? bot, SYSTEM, prompt)); } catch (err) { console.error("[skill pass]", (err as Error)?.message); return { proposed: false, reason: "failed" }; }
  if (!answer || answer.worth !== true) return { proposed: false, reason: "not worth" };
  const name = clip(anonymise(String(answer.name ?? "").trim(), known), 80);
  const steps = anonymise(String(answer.steps ?? "").trim(), known).slice(0, 8000);
  const when = clip(anonymise(String(answer.when ?? "").trim(), known), 300);
  const example = clip(anonymise(String(answer.example ?? "").trim(), known), 300);
  if (!name || !steps) return { proposed: false, reason: "not worth" };
  if (skills.list(bot.id).some((s) => s.name.toLowerCase() === name.toLowerCase())) return { proposed: false, reason: "known" };
  const evidence = proposalEvidence(bot.userId, name, when, known);
  rows.append(bot, { kind: "card", card: { type: "skill", name, when, steps, outside: false, status: "pending", ...(example ? { example } : {}), ...evidenceFields(evidence) } }, 0);
  bots.bumpUnread(bot.id);
  return { proposed: true, name };
}

/** Turn end (loop.ts): a person's request that took real work, without a skill offered by the bot itself. Never waits. */
export function maybeProposeSkill(bot: BotRecord, trigger: Trigger, turn: { toolsRun?: number; repeats: Map<string, number>; tainted: boolean }) {
  if (trigger.kind !== "user" || turn.tainted || (turn.toolsRun ?? 0) < MIN_TOOLS) return;
  const calls = [...turn.repeats.keys()];
  if (calls.some((c) => /^(skill_propose|skill_save):/.test(c))) return;
  void proposeSkillFromWork(bot, { request: trigger.text, calls, toolsRun: turn.toolsRun ?? 0 }).catch((err) => console.error("[skill pass]", err));
}

/** The latest work of the main chat, from its rows: the last person's message and the steps after it. */
export function latestWork(bot: BotRecord): WorkSummary | null {
  const list = rows.list(bot.id, bot.generation, 200);
  let i = list.length - 1;
  while (i >= 0 && !(list[i].body.kind === "message" && (list[i].body as { role: string }).role === "user")) i--;
  for (let j = i; j >= 0; j--) {
    const b = list[j].body;
    if (b.kind !== "message" || b.role !== "user") continue;
    const steps = list.slice(j).flatMap((r) => (r.body.kind === "step" && r.body.status === "done" ? [`${r.body.tool}:${JSON.stringify(r.body.args ?? {})}`] : []));
    if (steps.length >= 3) return { request: b.text, calls: steps, toolsRun: steps.length };
  }
  return null;
}

/** « Apprendre maintenant »: POST /bots/:id/skills/learn-now. */
export function registerSkillPassRoutes(api: Hono<any>) {
  api.post("/bots/:id/skills/learn-now", async (c) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id"));
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: "That bot does not exist." }, 404);
    const work = latestWork(bot);
    if (!work) return c.json({ proposed: false, reason: "small" });
    return c.json(await proposeSkillFromWork(bot, { ...work, toolsRun: Math.max(work.toolsRun, MIN_TOOLS) }, { now: true }));
  });
}
