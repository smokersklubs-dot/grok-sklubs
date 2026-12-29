import { copyFileSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { baseline } from "./001-baseline.js";
import { usageAndPrices } from "./002-usage-prices.js";
import { accountMail } from "./003-account-mail.js";
import { hosted } from "./004-hosted.js";
import { autoBackup } from "./005-auto-backup.js";
import { botPauses } from "./006-bot-pauses.js";
import { botVoices } from "./007-bot-voices.js";
import { usageCaps } from "./008-usage-caps.js";
import { skillDrafts } from "./009-skill-drafts.js";
import { today } from "./010-today.js";
import { botApiKeys } from "./011-bot-api-keys.js";
import { sentinel } from "./012-sentinel.js";
import { publicSignup } from "./013-public-signup.js";
import { emailGate } from "./014-email-gate.js";
import { subscriptionLimits } from "./015-subscription-limits.js";
import { announcements } from "./016-announcements.js";
import { pageVersions } from "./017-page-versions.js";
import { twoFactor } from "./018-two-factor.js";
import { freePlanOwnKeys } from "./019-free-plan-own-keys.js";
import { serverMailFromRelay } from "./020-server-mail-from-relay.js";
import { prepaidCredits } from "./021-prepaid-credits.js";
import { botFailures } from "./022-bot-failures.js";
import { githubIssueJobs } from "./025-github-issue-jobs.js";
import { studioAndGithub } from "./024-studio-and-github.js";
import { research } from "./026-research.js";
import { teamMcp } from "./027-team-mcp.js";
import { sectionInstructions } from "./028-section-instructions.js";
import { uploadSessions } from "./023-upload-sessions.js";
import { portableArchives } from "./029-portable-archives.js";
import { freeLlmApi } from "./030-freellmapi.js";
import { studioJobs } from "./031-studio-jobs.js";
import { connectorToolsCache } from "./032-connector-tools-cache.js";
import { validatedFacts } from "./033-validated-facts.js";
import { planFeatures } from "./034-plan-features.js";
import { reviewLists } from "./035-review-lists.js";
import { publishedTemplates } from "./036-published-templates.js";
import { memberPrefs } from "./037-member-prefs.js";
import { audienceHolds } from "./038-audience-holds.js";
import { nativeTerminalRegistry } from "./039-native-terminal-registry.js";
import { agentAskReceipts, addAskHistoryAck } from "./040-agent-ask-receipts.js";
import { addAskRecovery } from "./041-agent-ask-recovery.js";
import { bindNativeTerminalSessions } from "./042-native-terminal-binding.js";
import { assertNativeMigrationLineage } from "./lineage-guard.js";
import { convertDetachedV52 } from "./offline-v52.js";
import { unifiedMissionSchema } from "./045-unified-mission-schema.js";
import { unifiedSocialSchema } from "./046-unified-social-schema.js";
import { unifiedDesignSchema } from "./047-unified-design-schema.js";
import { missionsCreations } from "./048-missions-creations.js";
import { nativePushSchema } from "./049-native-push.js";
import { paddleSubscriptions } from "./050-paddle-subscriptions.js";
import { subscriptionAccountUsage } from "./051-subscription-account-usage.js";
import { telephony } from "./052-telephony.js";
import { composioAuthSchema } from "./054-composio-auth.js";
import { privateDesignSystemsSchema } from "./053-private-design-systems.js";
import { unifiedCreativeSchema, assertCompleteCreativeSchema, assertCreativeCopyLineage, unifiedCurrentCreativeSchema, assertCompleteCurrentCreativeSchema } from "./043-unified-creative-schema.js";
import { rollback } from "../sqltx.js";

/**
 * Versioned migrations (SK-P0-05). The database's version is SQLite's own `PRAGMA user_version` (0 on a database made
 * before this existed, or on a new file). Each step runs once, in its own transaction, and stamps its number in that same
 * transaction: a failing step leaves the database exactly as it was, at the previous version.
 *
 * Rules for a new step: append it here with the next number; never edit or reorder a step that shipped; keep it additive
 * where possible (the production database already holds data); a step that rewrites data must be safe to read by
 * the previous version of the code too, or say so in its comment.
 */
export interface Migration { version: number; name: string; up(db: DatabaseSync): void }

export const MIGRATIONS: Migration[] = [
  { version: 1, name: "baseline", up: baseline },
  { version: 2, name: "usage-prices", up: usageAndPrices },
  { version: 3, name: "account-mail", up: accountMail },
  { version: 4, name: "hosted", up: hosted },
  { version: 5, name: "auto-backup", up: autoBackup },
  { version: 6, name: "bot-pauses", up: botPauses },
  { version: 7, name: "bot-voices", up: botVoices },
  { version: 8, name: "usage-caps", up: usageCaps },
  { version: 9, name: "skill-drafts", up: skillDrafts },
  { version: 10, name: "today", up: today },
  { version: 11, name: "bot-api-keys", up: botApiKeys },
  { version: 12, name: "sentinel", up: sentinel },
  { version: 13, name: "public-signup", up: publicSignup },
  { version: 14, name: "email-gate", up: emailGate },
  { version: 15, name: "subscription-limits", up: subscriptionLimits },
  { version: 16, name: "announcements", up: announcements },
  { version: 17, name: "page-versions", up: pageVersions },
  { version: 18, name: "two-factor", up: twoFactor },
  { version: 19, name: "free-plan-own-keys", up: freePlanOwnKeys },
  { version: 20, name: "server-mail-from-relay", up: serverMailFromRelay },
  { version: 21, name: "prepaid-credits", up: prepaidCredits },
  { version: 22, name: "bot-failures", up: botFailures },
  { version: 23, name: "upload-sessions", up: uploadSessions },
  { version: 24, name: "studio-and-github", up: studioAndGithub },
  { version: 25, name: "github-issue-jobs", up: githubIssueJobs },
  { version: 26, name: "research", up: research },
  { version: 27, name: "team-mcp", up: teamMcp },
  { version: 28, name: "section-instructions", up: sectionInstructions },
  { version: 29, name: "portable-archives", up: portableArchives },
  { version: 30, name: "freellmapi", up: freeLlmApi },
  { version: 31, name: "studio-jobs", up: studioJobs },
  { version: 32, name: "connector-tools-cache", up: connectorToolsCache },
  { version: 33, name: "validated-facts", up: validatedFacts },
  { version: 34, name: "plan-features", up: planFeatures },
  { version: 35, name: "review-lists", up: reviewLists },
  { version: 36, name: "published-templates", up: publishedTemplates },
  { version: 37, name: "member-prefs", up: memberPrefs },
  { version: 38, name: "audience-holds", up: audienceHolds },
  // Re-run the additive main migrations idempotently for pre-release databases that used draft numbers 37/38.
  { version: 39, name: "native-terminal-registry", up(db) { memberPrefs(db); nativeTerminalRegistry(db); } },
  { version: 40, name: "agent-ask-receipts", up(db) { audienceHolds(db); agentAskReceipts(db); addAskHistoryAck(db); } },
  { version: 41, name: "agent-ask-recovery", up: addAskRecovery },
  { version: 42, name: "native-terminal-binding", up: bindNativeTerminalSessions },
  { version: 43, name: "unified-creative-schema", up: unifiedCreativeSchema },
  { version: 44, name: "unified-current-creative-schema", up: unifiedCurrentCreativeSchema },
  { version: 45, name: "unified-mission-schema", up: unifiedMissionSchema },
  { version: 46, name: "unified-social-schema", up: unifiedSocialSchema },
  { version: 47, name: "unified-design-schema", up: unifiedDesignSchema },
  { version: 48, name: "missions-creations", up: missionsCreations },
  { version: 49, name: "native-push", up: nativePushSchema },
  { version: 50, name: "paddle-subscriptions", up: paddleSubscriptions },
  // Renumbered 50 -> 51 at merge: both branches claimed version 50; neither had shipped.
  { version: 51, name: "subscription-account-usage", up: subscriptionAccountUsage },
  { version: 52, name: "telephony", up: telephony },
  { version: 53, name: "private-design-systems", up: privateDesignSystemsSchema },
  { version: 54, name: "composio-auth", up: composioAuthSchema },
];
export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export class NewerDatabaseError extends Error {
  constructor(public found: number, public supported: number) {
    super(`The database is at version ${found}, newer than this Ollobu understands (${supported}). It was opened by a more recent version: update Ollobu again, or restore the backup taken before that update (deploy/restore.sh). Nothing was changed.`);
  }
}

export interface MigrateResult { from: number; to: number; applied: string[]; backup: string | null }

const version = (db: DatabaseSync) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
const hasTables = (db: DatabaseSync) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get();

/** Pre-migration copies kept next to the database (the newest ones); older copies are removed. */
const KEEP_COPIES = 3;

/**
 * A consistent copy of the database before it is changed: `VACUUM INTO` writes a complete, standalone database file from
 * the live one (WAL included) — https://www.sqlite.org/lang_vacuum.html#vacuuminto . Only for a database that already
 * has tables; a new, empty file has nothing to lose.
 */
function copyBefore(db: DatabaseSync, dbPath: string, from: number, to: number): string | null {
  if (!dbPath || dbPath === ":memory:" || !hasTables(db)) return null;
  const dir = path.dirname(dbPath);
  const base = path.basename(dbPath);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const out = path.join(dir, `${base}.pre-v${from}-to-v${to}-${stamp}.bak`);
  if (existsSync(out)) rmSync(out);
  try {
    db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
  } catch {
    // VACUUM INTO needs SQLite 3.27; a plain file copy is the fallback (the server is starting: nothing else writes yet).
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    copyFileSync(dbPath, out);
  }
  const prefix = `${base}.pre-v`;
  const old = readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith(".bak"))
    .map((f) => ({ f, t: statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t || b.f.localeCompare(a.f));
  for (const { f } of old.slice(KEEP_COPIES)) rmSync(path.join(dir, f), { force: true });
  return out;
}

/** Brings the database up to the latest version. Throws NewerDatabaseError (and changes nothing) for a newer database. */
export function migrate(db: DatabaseSync, dbPath: string, steps: Migration[] = MIGRATIONS, log: (line: string) => void = () => {}): MigrateResult {
  const latest = steps[steps.length - 1].version;
  const from = version(db);
  if (from > latest) throw new NewerDatabaseError(from, latest);
  // Default production path only; custom migration fixtures keep their own contracts.
  if (steps === MIGRATIONS) {
    assertNativeMigrationLineage(db, from);
    if (from >= 44) assertCompleteCurrentCreativeSchema(db);
    else if (from >= 43) assertCompleteCreativeSchema(db);
  }
  const pending = steps.filter((s) => s.version > from);
  if (!pending.length) return { from, to: from, applied: [], backup: null };
  const existing = hasTables(db);
  const backup = copyBefore(db, dbPath, from, latest);
  if (backup) log(`Database copied before migration to ${backup}`);
  for (const step of pending) {
    db.exec("BEGIN IMMEDIATE");
    try {
      step.up(db);
      db.exec(`PRAGMA user_version = ${step.version}`);
      db.exec("COMMIT");
    } catch (err) {
      rollback(db);
      throw new Error(`Database migration ${step.version} (${step.name}) failed and was rolled back; the database stays at version ${version(db)}. ${(err as Error).message}`);
    }
    if (existing) log(`Database migration ${step.version} (${step.name}) applied.`);
  }
  return { from, to: latest, applied: pending.map((s) => `${s.version}-${s.name}`), backup };
}

/** Operator-only candidate for an isolated, reviewed offline database COPY.
 * Never called by normal startup; the original database must remain untouched.
 * Use the existing backup/transaction migrator, replay the additive native
 * steps 33–42 (the common history 1–32 is identical), then converge at 44.
 */
export function reconcileCreativeCopy(db: DatabaseSync, dbPath: string): MigrateResult {
  const from = version(db);
  const opened = db.prepare("PRAGMA database_list").all().find(row => row.name === "main")?.file;
  if (!dbPath.endsWith(".fin01-copy.sqlite") || !existsSync(dbPath) || typeof opened !== "string" ||
      path.resolve(opened) !== path.resolve(dbPath)) throw new Error("Explicit offline .fin01-copy.sqlite database required");
  assertCreativeCopyLineage(db, from);
  const step: Migration = {version:44,name:"unified-creative-copy",up(d) {
    // All these native migrations are additive and idempotent, including the draft repair steps.
    for (const native of MIGRATIONS.filter(m => m.version >= 33 && m.version <= 42)) native.up(d);
    unifiedCurrentCreativeSchema(d);
    assertNativeMigrationLineage(d,44);
    if (d.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Convergence foreign key violation");
    if (d.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("Convergence integrity check failed");
  }};
  return migrate(db, dbPath, [step]);
}

/** Offline-only conversion of the exact MRI01-E/F V52 lineage, preserving the detached input.
 * The native V45 schema includes its mission/creative DDL; only the terminal binding column is missing.
 * An unknown or runtime-extended schema is deliberately refused, not guessed or restamped in place.
 */
export function reconcileV52Copy(source: string, destination: string) {
  // The detached conversion still targets the exact V45 schema; newer steps run separately through the normal migrator.
  const native45 = MIGRATIONS.filter(m => m.version <= 45);
  if (native45.at(-1)?.version !== 45) throw new Error("Exact native V45 conversion steps required");
  const sourceSteps = [...MIGRATIONS.filter(m => m.version <= 41).map(m => m.up), unifiedMissionSchema, unifiedCurrentCreativeSchema];
  return convertDetachedV52(source, destination, sourceSteps, native45.map(m => m.up), bindNativeTerminalSessions);
}
