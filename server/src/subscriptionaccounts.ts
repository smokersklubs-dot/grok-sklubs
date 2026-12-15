import { createHmac } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Engine, SubscriptionAccountUsage, SubscriptionUsage } from "./shared.js";

export type AccountIdentity = { accountId: string; source: "claude-cli" | "codex-personal"; plan: string | null };
const key = (secret: string, owner: string, source: string, fields: string[]) =>
  createHmac("sha256", secret).update(JSON.stringify([owner, source, ...fields])).digest("hex");

/** CLI-reported identity, not proof of an entitlement. Require both account and organization.
 * Never read credentials files or persist raw email, organization or OAuth subject. */
export function claudeAccountIdentity(owner: string, secret: string, value: unknown): AccountIdentity | null {
  if (!owner || secret.length < 16 || !value || typeof value !== "object") return null;
  const a = value as Record<string, unknown>;
  if (a.loggedIn !== true || a.authMethod !== "claude.ai" || a.apiProvider !== "firstParty" ||
      typeof a.email !== "string" || !/^[^\s@]+@[^\s@]+$/.test(a.email) || a.email.length > 254 ||
      typeof a.orgId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(a.orgId)) return null;
  const plan = typeof a.subscriptionType === "string" && ["free","pro","max","team","enterprise"].includes(a.subscriptionType.toLowerCase()) ? a.subscriptionType.toLowerCase() : null;
  return { accountId: key(secret, owner, "claude-cli", [a.email.toLowerCase(), a.orgId.toLowerCase()]), source: "claude-cli", plan };
}
/** Subject from the existing verified OIDC grant, not the generic CLI label "ChatGPT". */
export function personalAccountIdentity(owner: string, secret: string, subject: string): AccountIdentity | null {
  if (!owner || secret.length < 16 || !subject || subject.length > 512) return null;
  return { accountId: key(secret, owner, "codex-personal", [subject]), source: "codex-personal", plan: null };
}
export function matchingAccount(before: AccountIdentity | null, after: AccountIdentity | null): AccountIdentity | null {
  return before && after && before.accountId === after.accountId && before.source === after.source
    ? { ...after, plan: before.plan === after.plan ? after.plan : null } : null;
}
const quota = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const date = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

/** Highest newly crossed default threshold per window. Unknown is never treated as zero.
 * The first known observation can warn; an older/equal observation cannot warn again. */
export type AccountQuotaAlert = { window: "fiveHour" | "sevenDay"; threshold: number };
export function crossedQuotaThreshold(previous: number | null, current: number | null): number | null {
  if (current === null || !Number.isFinite(current) || current < 0) return null;
  const previousKnown = previous !== null && Number.isFinite(previous) && previous >= 0 ? previous : -1;
  return [100,90,70].find(n => current >= n/100 && previousKnown < n/100) ?? null;
}
/** Keep a single latest snapshot per owner/account; a bot link is a last observation, never live auth.
 * Unknown identities overwrite only the bot link, not any account's existing quota. */
export function observeAccount(db: DatabaseSync, owner: string, botId: string, u: SubscriptionUsage, identity: AccountIdentity | null): AccountQuotaAlert[] {
  const alerts: AccountQuotaAlert[] = [];
  if (date(u.at) === null || (u.engine !== "claude-code" && u.engine !== "codex")) return alerts;
  if (!db.prepare("SELECT 1 FROM bots WHERE id=? AND user_id=?").get(botId, owner)) return alerts;
  if (identity && (!/^[a-f0-9]{64}$/.test(identity.accountId) ||
      identity.source !== (u.engine === "claude-code" ? "claude-cli" : "codex-personal"))) identity = null;
  if (identity) {
    const previous = db.prepare("SELECT five_hour,seven_day,at FROM subscription_account_usage WHERE user_id=? AND engine=? AND account_id=?").get(owner,u.engine,identity.accountId) as {five_hour:number|null;seven_day:number|null;at:number}|undefined;
    const updated = db.prepare(`INSERT INTO subscription_account_usage
      (user_id,engine,account_id,source,plan,five_hour,seven_day,resets_at,at) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,engine,account_id) DO UPDATE SET plan=excluded.plan,
        five_hour=excluded.five_hour,seven_day=excluded.seven_day,resets_at=excluded.resets_at,at=excluded.at
      WHERE excluded.at > subscription_account_usage.at`).run(owner,u.engine,identity.accountId,identity.source,identity.plan,
        quota(u.fiveHour),quota(u.sevenDay),date(u.resetsAt),u.at);
    if (Number(updated.changes)>0 && (!previous || u.at>previous.at)) {
      for (const [window,oldValue,newValue] of [["fiveHour",previous?.five_hour??null,quota(u.fiveHour)],["sevenDay",previous?.seven_day??null,quota(u.sevenDay)]] as const) {
        const threshold=crossedQuotaThreshold(oldValue,newValue);
        if(threshold!==null) alerts.push({window,threshold});
      }
    }
  }
  db.prepare(`INSERT INTO subscription_bot_usage(user_id,bot_id,engine,account_id,at) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id,bot_id,engine) DO UPDATE SET account_id=excluded.account_id,at=excluded.at
    WHERE excluded.at >= subscription_bot_usage.at`).run(owner,botId,u.engine,identity?.accountId ?? null,u.at);
  return alerts;
}
type Row = { engine: Engine; account_id: string; source: AccountIdentity["source"]; plan: string | null; five_hour: number | null; seven_day: number | null; resets_at: number | null; at: number };
const view = (r: Row): SubscriptionAccountUsage => ({ engine:r.engine, accountId:r.account_id, source:r.source, plan:r.plan,
  fiveHour:r.five_hour, sevenDay:r.seven_day, resetsAt:r.resets_at, at:r.at });
export function accountUsage(db: DatabaseSync, owner: string): SubscriptionAccountUsage[] {
  return (db.prepare("SELECT * FROM subscription_account_usage WHERE user_id=? ORDER BY engine, account_id").all(owner) as unknown as Row[]).map(view);
}
export function lastBotAccountUsage(db: DatabaseSync, owner: string, botId: string, engine: Engine): SubscriptionAccountUsage | null {
  const r = db.prepare(`SELECT a.* FROM subscription_bot_usage b JOIN subscription_account_usage a
    ON a.user_id=b.user_id AND a.engine=b.engine AND a.account_id=b.account_id
    JOIN bots bot ON bot.id=b.bot_id AND bot.user_id=b.user_id
    WHERE b.user_id=? AND b.bot_id=? AND b.engine=?`).get(owner,botId,engine) as unknown as Row | undefined;
  return r ? view(r) : null;
}
