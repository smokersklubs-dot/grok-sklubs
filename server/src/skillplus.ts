import type { Hono } from "hono";
import { computerKind } from "./computer.js";
import { connectors } from "./connectors.js";
import { q } from "./db.js";
import { accounts as nativeAccounts } from "./native/accounts.js";
import { TOOL_GROUPS, type ToolGroup } from "./shared.js";
import { bots, skills, type BotRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * Skills, more (our own code):
 *  - OPENCLAW D5 « Compétence active seulement si ce dont elle a besoin est là »: a skill may list prerequisites —
 *    "app:<name>" (a connected app or built-in account of that name, ready), "tool:<family>" (a tool family the bot has
 *    not switched off, shared.ts TOOL_GROUPS), "computer" (the bot has its own computer). While one is missing, the skill
 *    is not given to the bot (skillhealth.ts promptSkills): its name is listed with what it needs, never its steps.
 *  - NIGHTLY-LABS l.112 « Essayer la compétence »: an example request kept with the skill; the app's « Essayer » button
 *    puts it in the message box (web SkillTry.tsx). A proposed skill card carries one too (agent/skillpass.ts).
 * Stored beside the skill (table at module load): nothing in the skills table changes.
 *   GET /bots/:id/skills/plus         { skills: { [skillId]: { example, requires, missing } } }
 *   PUT /skills/:id/plus              { example?, requires? }
 */
q.run("CREATE TABLE IF NOT EXISTS skill_plus (skill_id TEXT PRIMARY KEY, example TEXT NOT NULL DEFAULT '', requires TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL)");

export interface SkillPlus { example: string; requires: string[] }
const PREREQ = /^(app:[^\s,;]{1,60}|tool:[a-z]+|computer)$/;
export const MAX_PREREQS = 8;
export const EXAMPLE_CHARS = 300;

/** An error the owner can fix, or the clean list. */
export function checkPrereqs(raw: unknown): string[] | { error: string } {
  if (!Array.isArray(raw)) return { error: "requires must be a list." };
  if (raw.length > MAX_PREREQS) return { error: `A skill has ${MAX_PREREQS} prerequisites at most.` };
  const out: string[] = [];
  for (const v of raw) {
    const p = typeof v === "string" ? v.trim().replace(/^tool:\s*/i, "tool:").replace(/^app:\s*/i, "app:") : "";
    if (!PREREQ.test(p) || (p.startsWith("tool:") && !(TOOL_GROUPS as readonly string[]).includes(p.slice(5)))) return { error: `Unknown prerequisite “${String(v).slice(0, 60)}”: write app:<app name>, tool:<family> or computer.` };
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

export const skillPlus = {
  get(skillId: string): SkillPlus {
    const r = q.get<{ example: string; requires: string }>("SELECT example, requires FROM skill_plus WHERE skill_id = ?", skillId);
    let requires: string[] = [];
    try { requires = r ? JSON.parse(r.requires) : []; } catch { /* unreadable: none */ }
    return { example: r?.example ?? "", requires };
  },
  /** A part left undefined keeps its value. */
  set(skillId: string, f: Partial<SkillPlus>): SkillPlus {
    const cur = skillPlus.get(skillId);
    const next = { example: typeof f.example === "string" ? f.example.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, EXAMPLE_CHARS) : cur.example, requires: f.requires ?? cur.requires };
    q.run("INSERT INTO skill_plus (skill_id, example, requires, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(skill_id) DO UPDATE SET example = excluded.example, requires = excluded.requires, updated_at = excluded.updated_at",
      skillId, next.example, JSON.stringify(next.requires), Date.now());
    return next;
  },
};

const fold = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The prerequisites of this skill the bot does not have right now. */
export function missingPrereqs(bot: Pick<BotRecord, "id" | "userId" | "disabledTools">, skillId: string): string[] {
  const { requires } = skillPlus.get(skillId);
  if (!requires.length) return [];
  let apps: string[] | null = null;
  const appNames = () => (apps ??= [
    ...connectors.list(bot.userId).filter((k) => k.status === "ready").map((k) => fold(k.name)),
    ...nativeAccounts.list(bot.userId).filter((a) => a.status === "ready").flatMap((a) => [fold(a.name), fold(a.app)]),
  ]);
  return requires.filter((p) => {
    if (p === "computer") return computerKind() !== "linux";
    if (p.startsWith("tool:")) return bot.disabledTools.includes(p.slice(5) as ToolGroup);
    const want = fold(p.slice(4));
    return !appNames().some((n) => n === want || n.startsWith(`${want} `) || n.includes(want));
  });
}

export function registerSkillPlusRoutes(api: Hono<any>) {
  api.get("/bots/:id/skills/plus", (c) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id"));
    if (!bot || bot.kind !== "agent") return c.json({ error: refusalText(c, "That bot does not exist.") }, 404);
    const out: Record<string, SkillPlus & { missing: string[] }> = {};
    for (const s of skills.list(bot.id)) { const p = skillPlus.get(s.id); if (p.example || p.requires.length) out[s.id] = { ...p, missing: missingPrereqs(bot, s.id) }; }
    return c.json({ skills: out });
  });
  api.put("/skills/:id/plus", async (c) => {
    const s = skills.owned(c.get("user").id, c.req.param("id"));
    if (!s) return c.json({ error: refusalText(c, "That skill does not exist.") }, 404);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    let requires: string[] | undefined;
    if (b.requires !== undefined) { const r = checkPrereqs(b.requires); if (!Array.isArray(r)) return c.json({ error: r.error }, 400); requires = r; }
    if (b.example !== undefined && typeof b.example !== "string") return c.json({ error: refusalText(c, "example must be text.") }, 400);
    const saved = skillPlus.set(s.id, { example: b.example as string | undefined, requires });
    const bot = bots.byId(s.botId)!;
    return c.json({ plus: { ...saved, missing: missingPrereqs(bot, s.id) } });
  });
}
