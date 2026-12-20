import { createHash } from "node:crypto";
import { q } from "../db.js";
import type { MethodImpact, Period } from "../clientshared/evolution.js";
import { rankMethods } from "./appmethods.js";
import { memoryKeep } from "./memorykeep.js";

// Version the link, not a copy of the owner's words. Only shipped method identifiers are stored as domains.
q.run(`CREATE TABLE IF NOT EXISTS lesson_method_links (
 rule_id TEXT PRIMARY KEY REFERENCES rules(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
 digest TEXT NOT NULL, domains TEXT NOT NULL, disabled_at INTEGER)`);
const DAY = 86_400_000;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const domain = (text: string) => rankMethods(text)[0]?.entry.id;
export function trackMethod(rule: {id:string; text:string}, botId: string, evidence: string[]) {
  const domains = [...new Set(evidence.map(domain).filter(Boolean))];
  q.run("INSERT INTO lesson_method_links (rule_id,bot_id,digest,domains) VALUES (?,?,?,?)", rule.id, botId, digest(rule.text), JSON.stringify(domains));
}

interface Sample {
  at: number; started: number; finished: number; outcome: string; reviewed: number; objective: string;
}
export function samples(userId: string, botId: string, start: number, end: number) {
  // A review that still waits on the owner is neither a failed goal nor an approved result.
  const allowed = memoryKeep.derivativeFilter(botId);
  return q.all<Sample>(`SELECT l.at, l.objective, COALESCE(g.created_at,l.at) started,
    COALESCE(g.updated_at,l.at) finished, l.outcome,
    CASE WHEN g.status='complete' AND g.evidence<>'' AND
      (SELECT COUNT(*) FROM goal_criteria c WHERE c.goal_id=g.id AND c.evidence<>'') >= 3 AND
      NOT EXISTS(SELECT 1 FROM goal_criteria c WHERE c.goal_id=g.id AND c.evidence='')
    THEN 1 ELSE 0 END reviewed
    FROM work_lessons l LEFT JOIN bot_goals g ON g.id=l.goal_id AND g.bot_id=l.bot_id AND g.user_id=l.user_id
    WHERE l.bot_id=? AND l.user_id=? AND l.at>=? AND l.at<?
    AND NOT EXISTS(SELECT 1 FROM goal_reviews r WHERE r.goal_id=l.goal_id)
    ORDER BY l.at DESC, l.id DESC LIMIT 500`, botId, userId, start, end).filter(x=>allowed(x.objective)===x.objective);
}
export function period(list: Sample[]): Period {
  const times = list.filter(x => x.finished > x.started).map(x => x.finished - x.started);
  return { total: list.length, completed: list.filter(x => x.outcome === "success").length,
    reviewed: list.filter(x => x.outcome === "success" && x.reviewed === 1).length,
    blocked: list.filter(x => x.outcome === "failure").length,
    averageSeconds: times.length ? Math.round(times.reduce((s,n) => s+n,0)/times.length/1000) : null };
}

interface Link { id: string; botId: string; at: number; enabled: number; text: string; domains: string; digest: string; disabled: number | null }
function activeVersion(l: Link) { return digest(l.text) === l.digest; }
function version(l: Link) { return digest(JSON.stringify([l.id,l.botId,l.at,l.enabled,l.digest,l.disabled])); }
function links(userId: string, botId?: string) {
  return q.all<Link>(`SELECT r.id,r.bot_id botId,p.at,r.enabled,r.text,m.domains,m.digest,m.disabled_at disabled
    FROM work_lesson_proposals p JOIN rules r ON r.id=p.rule_id AND p.user_id=r.user_id
    JOIN lesson_method_links m ON m.rule_id=r.id AND m.bot_id=r.bot_id
    WHERE p.user_id=? AND p.status='accepted' AND (? IS NULL OR r.bot_id=?)
    ORDER BY p.at DESC LIMIT 60`,userId,botId ?? null,botId ?? null).filter(activeVersion);
}
/** Observational comparison. No promotion or auto-training: report denominator and reviewed subset, not a causal score. */
export function impact(userId: string, at: number, botId?: string): MethodImpact[] {
  const out: MethodImpact[] = [];
  for (const l of links(userId, botId)) {
    if (memoryKeep.derivativeFilter(l.botId)(l.text) !== l.text) continue;
    const domains = new Set<string>(JSON.parse(l.domains));
    const end = Math.min(l.disabled ?? at+1,l.at + 30*DAY,at+1);
    const list = domains.size ? samples(userId,l.botId,l.at-30*DAY,end).filter(x=>domains.has(domain(x.objective) ?? "")) : [];
    out.push({id:l.id,botId:l.botId,text:l.text,at:l.at,enabled:!!l.enabled,revision:version(l),
      before:period(list.filter(x=>x.finished < l.at && x.at < l.at)), after:period(list.filter(x=>x.started >= l.at && x.at >= l.at))});
  }
  return out;
}
/** Revert just this learned rule. A later owner edit or transfer must never be undone by a stale screen. */
export function withdrawMethod(userId:string, botId:string, id:string, revision:string, at:number): boolean {
  return q.tx(()=>{
    const l=links(userId,botId).find(x=>x.id===id);
    if (!l || !l.enabled || version(l)!==revision) return false;
    q.run("UPDATE rules SET enabled=0 WHERE id=? AND user_id=? AND bot_id=?",id,userId,botId);
    q.run("UPDATE lesson_method_links SET disabled_at=? WHERE rule_id=?",at,id);
    return true;
  });
}
