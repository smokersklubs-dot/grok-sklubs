import { experienceCount } from "./agent/lessonvisibility.js";
import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { body, fail } from "./routeinput.js";
import { workLessons } from "./agent/worklessons.js";
import { activeSkillCount, MAX_BOT_SKILLS, metaOf, needsRevision } from "./skillhealth.js";
import { settingVersions } from "./identityfiles.js";
import { bots, skills, now, type UserRecord, type BotRecord } from "./store.js";
import { rules } from "./rules.js";
import { identityDocs } from "./botcare.js";
import { coaching, changeCoaching, isDimension } from "./agent/coaching.js";
import { impact, period, samples, withdrawMethod } from "./agent/methodimpact.js";
import type { Evolution } from "./clientshared/evolution.js";

const MONTH = 30 * 86_400_000;
const count = (sql:string, botId:string) => q.get<{n:number}>("SELECT count(*) n FROM "+sql,botId)!.n;
const memory = "memories WHERE bot_id=? AND (until_day IS NULL OR until_day>=date('now'))";
const edits = "memory_history h JOIN memories m ON m.id=h.memory_id AND m.bot_id=h.bot_id WHERE h.bot_id=? AND h.action='edited' AND m.status='active' AND (m.until_day IS NULL OR m.until_day>=date('now'))";
const activity = (sql: string, id: string) => q.all<{at:number}>("SELECT "+sql+" ORDER BY at DESC LIMIT 10", id);

// Owner-only projection of the native stores. Never return private lesson text, raw feedback, removed
// memories, approval payloads, skill bodies or generated personality scores. Recompute after each change.
export function evolution(bot: BotRecord, at=now()): Evolution {
  const {id, userId} = bot;
  const methods = impact(userId,at,id);
  const recent = samples(userId,id,at-MONTH+1,at+1);
  const previous = samples(userId,id,at-2*MONTH+1,at-MONTH+1);
  const own = skills.usable(id);
  const available = skills.available(id).filter(x=>!x.own);
  const approvals = q.all<{tool:string}>("SELECT tool FROM approvals WHERE bot_id=? AND user_id=? AND status='pending' ORDER BY created_at DESC",id,userId);
  const uncertain = count("executions WHERE bot_id=? AND status='uncertain'",id);
  const corrected = count(edits,id);
  const contested = count(memory+" AND status='contested'",id);
  const confirmed = count(memory+" AND status='active' AND confidence='confirmed'",id);
  const milestones: Evolution["milestones"] = [
    ...recent.filter(x=>x.reviewed).map(x=>({kind:"review" as const,at:x.at})),
    ...own.map(x=>({kind:"skill" as const,at:x.createdAt})),
    ...activity("h.at AS at FROM "+edits,id).map(x=>({kind:"correction" as const,at:x.at})),
    ...methods.map(x=>({kind:"method" as const,at:x.at})),
    ...activity("at FROM companion_coaching WHERE bot_id=?",id).map(x=>({kind:"focus" as const,at:x.at})),
  ];
  const habits = rules.forBot(userId,id).filter(r=>r.botId===id && !methods.some(m=>m.id===r.id)).map(r=>r.text);
  const counts = {
    identity:identityDocs.list(id).length, care:count("feedback WHERE bot_id=?",id),
    memory:count(memory+" AND status='active'",id), experience:experienceCount(userId,id),
    judgment:count(`bot_goals g WHERE g.bot_id=? AND g.status='complete' AND g.evidence<>''
      AND (SELECT COUNT(*) FROM goal_criteria c WHERE c.goal_id=g.id AND c.evidence<>'')>=3
      AND NOT EXISTS(SELECT 1 FROM goal_criteria c WHERE c.goal_id=g.id AND c.evidence='')`,id),
    limits:approvals.length, initiative:count("nudges WHERE bot_id=?",id), intuition:own.length,
    discernment:contested, responsibility:uncertain, adaptation:corrected, collective:available.length,
  };
  return {
    profile:coaching(id),counts,current:period(recent),previous:period(previous),confirmed,contested,corrected,uncertain,
    methods,habits,learned:own.map(s=>s.name),shared:available.map(s=>s.name),
    approvals:approvals.map(x=>x.tool), milestones:milestones.sort((a,b)=>b.at-a.at).slice(0,10),
  };
}
function owned(c:Context) {
  const bot=bots.owned((c.get("user") as UserRecord).id, c.req.param("id") ?? "");
  if (!bot || bot.kind!=="agent") return fail(404, "That bot does not exist.");
  c.header("Cache-Control","private, no-store");
  return bot;
}
export function registerEvolution(api:Hono<any>) {
  api.get("/bots/:id/evolution",c=>{
    const bot = owned(c);
    // Keep the existing detailed owner screen compatible. The lightweight profile
    // never downloads raw lesson texts or proof when opening an agent card.
    if (c.req.query("view") === "profile") return c.json(evolution(bot));
    return c.json(evolutionOf(bot));
  });
  api.patch("/bots/:id/evolution",async c=>{
    const data=await body(c);
    const bot=owned(c);
    const {revision,focus,version}=data;
    if (Object.keys(data).some(k=>!["revision","focus","version"].includes(k)) ||
      !Number.isSafeInteger(revision) || revision<0 || (version!==1 && version!==2) || !(focus===null || isDimension(focus)))
      return fail(400, "Invalid profile setting.");
    if (!changeCoaching(bot.id,{revision,focus,version},now())) return fail(409, "The profile changed. Refresh it first.");
    return c.json(evolution(bot));
  });
  api.post("/bots/:id/evolution/methods/:rule/withdraw",async c=>{
    const {revision}=await body(c);
    const bot=owned(c);
    if (!withdrawMethod(bot.userId,bot.id,c.req.param("rule"),revision,now()))
      return fail(409, "This rule changed or is unavailable.");
    return c.json(evolution(bot));
  });
}

/**
 * Chantier 9 (plan apprentissage 2026-12-20), « Intelligence et évolution » of one bot, owner only (others: 404):
 * what it learned from its work (lessons with their proof and the owner's verdict), its methods with how they fare
 * (reads, failures, « à revoir »), and every kept version of its settings. Nothing new is stored here: one read over
 * the real stores (worklessons.ts, skillhealth.ts, bot_revisions); the answers go through their own routes
 * (PATCH /work-lessons/:id, POST /bots/:id/revisions/:rid/restore, the skill routes).
 *   GET /bots/:id/evolution   { lessons, counts, skills, skillCount, maxSkills, revisions }
 */
const DAY = 86400_000;
export function evolutionOf(bot: BotRecord, at = Date.now()) {
  const {userId,id:botId} = bot;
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
    revisions: settingVersions(bot, 20).map((r) => ({ id: r.id, createdAt: r.createdAt, undoneAt: r.undoneAt, fields: Object.keys(r.after) })),
  };
}
