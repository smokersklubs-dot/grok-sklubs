import type { Context, Hono } from "hono";
import { workLessons } from "./agent/worklessons.js";
import { activeSkillCount, MAX_BOT_SKILLS, metaOf, needsRevision } from "./skillhealth.js";
import { bots, revisions, skills, type UserRecord } from "./store.js";

/**
 * Chantier 9 (plan apprentissage 2026-12-20), « Intelligence et évolution » of one bot, owner only (others: 404):
 * what it learned from its work (lessons with their proof and the owner's verdict), its methods with how they fare
 * (reads, failures, « à revoir »), and every kept version of its settings. Nothing new is stored here: one read over
 * the real stores (worklessons.ts, skillhealth.ts, bot_revisions); the answers go through their own routes
 * (PATCH /work-lessons/:id, POST /bots/:id/revisions/:rid/restore, the skill routes).
 *   GET /bots/:id/evolution   { lessons, counts, skills, skillCount, maxSkills, revisions }
 */
const DAY = 86400_000;
export function evolutionOf(userId: string, botId: string, at = Date.now()) {
  const lessons = workLessons.list(userId, 100, botId);
  const recent = lessons.filter((l) => l.at >= at - 30 * DAY);
  const own = skills.list(botId).filter((s) => !s.draft).map((s) => {
    const m = metaOf(s.id);
    return { id: s.id, name: s.name, uses: m.uses, failures: m.failures, failsSinceSave: m.failsSinceSave, recentFailures: m.recentFailures, state: m.state, needsRevision: needsRevision(s.id, m) };
  });
  return {
    lessons,
    counts: { success30: recent.filter((l) => l.outcome === "success").length, failure30: recent.filter((l) => l.outcome === "failure").length, proposed: lessons.filter((l) => l.status === "proposed").length, accepted: lessons.filter((l) => l.status === "accepted").length },
    skills: own, skillCount: activeSkillCount(botId), maxSkills: MAX_BOT_SKILLS,
    revisions: revisions.list(botId, 20).map((r) => ({ id: r.id, createdAt: r.createdAt, undoneAt: r.undoneAt, fields: Object.keys(r.after) })),
  };
}

export function registerEvolutionRoutes(api: Hono<any>) {
  api.get("/bots/:id/evolution", (c: Context) => {
    const user = c.get("user") as UserRecord;
    const b = bots.owned(user.id, c.req.param("id") ?? "");
    if (!b || b.kind !== "agent") return c.json({ error: "That bot does not exist." }, 404);
    return c.json(evolutionOf(user.id, b.id));
  });
}
