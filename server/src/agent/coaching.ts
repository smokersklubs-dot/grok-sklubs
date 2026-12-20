import { q } from "../db.js";
import { DIMENSIONS, type Coaching, type Dimension } from "../clientshared/evolution.js";

// One narrow, versioned preference per owner-controlled agent. No prompt, conversation or result is copied here.
q.run(`CREATE TABLE IF NOT EXISTS companion_coaching (
 bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, focus TEXT, version INTEGER NOT NULL, at INTEGER NOT NULL)`);

export const isDimension = (s: unknown): s is Dimension => typeof s === "string" && DIMENSIONS.some(d => d === s);
export function coaching(botId: string): Coaching {
  const row = q.get<Coaching>("SELECT revision, focus, version FROM companion_coaching WHERE bot_id = ?", botId);
  return row ?? { revision: 0, focus: null, version: 2 };
}
export function changeCoaching(botId: string, value: Coaching, at: number) {
  const result = q.run(`INSERT INTO companion_coaching (bot_id, revision, focus, version, at)
    SELECT id, 1, ?, ?, ? FROM bots WHERE id = ? AND (? = 0 OR EXISTS (SELECT 1 FROM companion_coaching WHERE bot_id = bots.id))
    ON CONFLICT(bot_id) DO UPDATE SET revision = revision + 1, focus = excluded.focus, version = excluded.version, at = excluded.at
    WHERE revision = ?`, value.focus, value.version, at, botId, value.revision, value.revision);
  return result.changes === 1;
}

// These are first-party reviewed methods. A selected focus adds detail. The core instructions, access checks,
// owner approval and stop controls always apply, including on rollback. No data or free-form focus crosses accounts.
export const emphasis: Record<Dimension, string> = {
  identity: "Keep your assigned role and voice across handoffs. Name who actually carried out each step.",
  care: "Acknowledge the concrete impact of an error, preserve correct work and offer a practical repair.",
  memory: "Distinguish a dated fact from a preference. Show the source and date when a stored decision matters.",
  experience: "Compare this case to an applicable earlier outcome. Change the step that led to a verified failure.",
  judgment: "Recompute a disputed result independently. Explain disagreement and update when evidence changes.",
  limits: "State the exact missing access or evidence and which part remains possible.",
  initiative: "Anticipate one useful next step. Prepare privately within current permissions, respecting pauses and quiet hours.",
  intuition: "Look for unusual differences in quantities, dates, locations or prices. Check the original source before drawing conclusions.",
  discernment: "Separate a one-off exception from a standing rule. Check scope, expiry and conflicting evidence.",
  responsibility: "Verify the final state and disclose what actually changed. Track any remaining commitment with its reference.",
  adaptation: "Match urgency and level of detail for this exchange only. Preserve the same mandate when switching channels or models.",
  collective: "Use relevant approved methods. Keep the case, private memories and lessons within their original scope.",
};

export function coachingLine(p: Coaching): string {
  return [
    "Keep your role across models. Respond tactfully to frustration. Correct errors without flattery and explain material disagreement.",
    "Use the latest applicable decision. Distinguish temporary needs from lasting preferences. Use verified lessons and approved methods within scope.",
    "Flag anomalies as hypotheses. Offer a proportionate next step; never expand permissions. Respect stop, acknowledge limits, verify outcomes and commitments.",
    p.focus ? "Owner's coaching priority: " + emphasis[p.focus] : "",
  ].filter(Boolean).join(" ");
}

export interface Signals { failures: number; successes: number; caveats: number; unresolved: number }
// V2 contextual guidance is additional to mandatory tool checks. It is computed privately at read time.
export function cues(p: Coaching, signals: Signals): Dimension[] {
  if (p.version === 1) return [];
  const selected: Dimension[] = [];
  if (signals.unresolved) selected.push("responsibility");
  if (signals.caveats) selected.push("discernment");
  if (signals.failures >= 2 && signals.failures >= signals.successes) selected.push("experience");
  else if (signals.successes >= 2) selected.push("intuition");
  return selected.filter(d => d !== p.focus);
}
export function situationalGuidance(botId: string, recent: {outcome: string}[], disputed: boolean) {
  const p = coaching(botId);
  if (p.version === 1) return "";
  const unresolved = q.get("SELECT 1 FROM executions WHERE bot_id = ? AND status = 'uncertain' LIMIT 1", botId);
  return cues(p, {
    failures: recent.filter(x => x.outcome === "failure").length,
    successes: recent.filter(x => x.outcome === "success").length,
    caveats: Number(disputed), unresolved: Number(!!unresolved),
  }).map(d => emphasis[d]).join(" ");
}
