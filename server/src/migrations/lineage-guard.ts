import { DatabaseSync } from "node:sqlite";
import { assertMissionSchema } from "./045-unified-mission-schema.js";
import { assertSocialSchema } from "./046-unified-social-schema.js";
import { assertDesignSchema } from "./047-unified-design-schema.js";
import { assertComposioAuthSchema } from "./054-composio-auth.js";
import { assertPrivateDesignSystemsSchema } from "./053-private-design-systems.js";
import { subscriptionAccountUsage } from "./051-subscription-account-usage.js";

/** Refuse foreign/pre-stamped tables, including DDL with the expected columns but
 * weaker ownership or uniqueness constraints. Never adopt another branch implicitly. */
function assertSubscriptionSchema(db: DatabaseSync, version: number): void {
  const objects = (d: DatabaseSync) => d.prepare("SELECT name,type,tbl_name,sql FROM sqlite_master WHERE lower(name) IN ('subscription_account_usage','subscription_bot_usage') OR lower(tbl_name) IN ('subscription_account_usage','subscription_bot_usage') ORDER BY name").all();
  const actual = objects(db);
  const fail = () => { throw new Error(`Database schema lineage mismatch at version ${version}: divergent subscription account schema. Use a reviewed offline copy; no database changes were made.`); };
  if (version < 51) { if (actual.length) fail(); return; } // subscription-account-usage is V51 (paddle took V50 at merge)
  const scratch = new DatabaseSync(":memory:");
  try {
    subscriptionAccountUsage(scratch);
    if (JSON.stringify(actual) !== JSON.stringify(objects(scratch))) fail();
  } finally { scratch.close(); }
}

/** Read-only preflight for the known main/C01–C04 migration lineage. A version
 * number alone is not proof of schema identity across parallel branches. */
export function assertNativeMigrationLineage(db: DatabaseSync, version: number): void {
  assertSubscriptionSchema(db, version);
  assertPrivateDesignSystemsSchema(db, version);
  assertComposioAuthSchema(db, version);
  assertCommonLineage(db, version);
}

/** Explicit detached-copy preflight for the unpublished V50 quota branch. Native startup never uses this. */
export function assertDetachedQuotaV50(db: DatabaseSync): void {
  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) !== 50) throw new Error("Expected detached draft V50");
  assertSubscriptionSchema(db, 51); // exactly the canonical quota tables, constraints and auxiliary objects
  assertCommonLineage(db, 49); // all canonical history through V49, not Paddle V50
  if (db.prepare("SELECT 1 FROM pragma_table_info('subscriptions') WHERE lower(name)='operator_hold'").get() ||
      db.prepare("SELECT 1 FROM sqlite_master WHERE lower(name) GLOB 'paddle_subscription*' OR lower(tbl_name) GLOB 'paddle_subscription*'").get()) {
    throw new Error("Draft V50 has conflicting Paddle metadata; refusing offline conversion");
  }
}

function assertCommonLineage(db: DatabaseSync, version: number): void {
  assertSocialSchema(db, version >= 46);
  assertDesignSchema(db, version >= 47);
  if (version < 33) { assertMissionSchema(db, false); return; }
  const exists = (name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const columns = (name: string) => new Set(db.prepare("SELECT name FROM pragma_table_info(?)").all(name).map(r => r.name));
  const missing: string[] = [];
  const table = (name: string) => { if (!exists(name)) missing.push(name); };
  const column = (name: string, field: string) => { if (!columns(name).has(field)) missing.push(name + "." + field); };
  table("validated_facts"); table("fact_settings");
  if (version >= 34) { column("plans", "shared_agents"); column("plans", "meetings"); }
  if (version >= 35) table("review_lists");
  if (version >= 36) table("published_templates");
  // Earlier unpublished #124 drafts used 37/38 for terminals/receipts.
  // Existing migrations 39/40 explicitly repair the missing main tables.
  const oldDraft37 = version <= 38 && exists("native_terminal_operations") && exists("native_terminal_sessions");
  const oldDraft38 = version === 38 && oldDraft37 && exists("agent_ask_receipts");
  if (version >= 37 && !oldDraft37) table("member_prefs");
  if (version >= 38 && version !== 39 && !oldDraft38) table("audience_holds");
  if (version >= 39) { table("native_terminal_operations"); table("native_terminal_sessions"); }
  if (version >= 40) { table("agent_ask_receipts"); column("agent_ask_receipts", "history_stored_at"); }
  if (version >= 41) for (const field of ["recovery_text", "recovery_checked_at", "recovery_status"]) column("agent_ask_receipts", field);
  if (version >= 42) column("native_terminal_sessions", "launch_binding");
  // V48 is the Missions/Creations migration already merged to main. An unpublished
  // LIVE01 draft used 48 for native push instead. Never infer lineage from the number.
  if (version >= 48) {
    for (const [name, fields] of Object.entries({
      missions: ["id","user_id","title","status","rev"],
      work_links: ["object_kind","object_id","kind","ref"],
      work_events: ["object_kind","object_id","rev","actor_id","kind"],
      creation_versions: ["id","creation_id","n","author_id"],
      creations: ["kind","status","mission_id","current_version_id","rev","created_by"],
    })) {
      table(name);
      for (const field of fields) column(name,field);
    }
    for (const name of ["creation_versions_no_update","creation_versions_no_delete","work_events_no_update","work_events_no_delete"])
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?").get(name)) missing.push(name);
  }
  if (version >= 49) {
    table("native_push_devices");
    for (const field of ["id","user_id","session_hash","platform","app_id","environment","token_hash","token_enc","label","enabled","created_at","refreshed_at","last_ok_at","failures"]) column("native_push_devices",field);
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='native_push_devices_user'").get()) missing.push("native_push_devices_user");
  } else if (exists("native_push_devices")) {
    // Pre-49 native registrations belong to an unreleased or manually altered database.
    // Refuse rather than skip the canonical V48 or silently restamp an unknown schema.
    throw new Error(`Database schema lineage mismatch at version ${version}: native push table already present before canonical V49. Use a reviewed offline copy; no database changes were made.`);
  }
  if (version >= 50) {
    column("subscriptions", "operator_hold");
    for (const [name, fields] of Object.entries({
      paddle_subscription_checkouts: ["id","user_id","plan_id","amount_minor","environment","product_id","transaction_id","checkout_url","state","created_at","updated_at"],
      paddle_subscriptions: ["id","user_id","checkout_id","customer_id","status","event_at","event_id","period_end","cancel_at"],
    })) { table(name); for (const field of fields) column(name, field); }
    for (const [type, name] of [["index", "paddle_subscription_checkout_pending"], ["trigger", "paddle_subscription_account_delete"]])
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type=? AND name=?").get(type, name)) missing.push(name);
  }
  // V52 telephony (052-telephony.ts). A foreign « V52 » (the detached MRI01-E/F lineage, offline-v52.ts) has none of these.
  if (version >= 52) for (const name of ["phone_rules", "phone_dnc", "phone_optouts", "phone_log", "approval_calls", "whatsapp_cloud_windows"]) table(name);
  if (missing.length) throw new Error(`Database schema lineage mismatch at version ${version}: missing ${missing.join(", ")}. Use a reviewed consolidation migration on a backup; no database changes were made.`);
  assertMissionSchema(db, version >= 45);
}
