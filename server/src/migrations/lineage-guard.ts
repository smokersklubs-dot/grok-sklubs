import type { DatabaseSync } from "node:sqlite";
import { assertMissionSchema } from "./045-unified-mission-schema.js";
import { assertSocialSchema } from "./046-unified-social-schema.js";
import { assertDesignSchema } from "./047-unified-design-schema.js";

/** Read-only preflight for the known main/C01–C04 migration lineage. A version
 * number alone is not proof of schema identity across parallel branches. */
export function assertNativeMigrationLineage(db: DatabaseSync, version: number): void {
  assertSocialSchema(db, version >= 46);
  assertDesignSchema(db, version >= 47);
  if (version >= 48 && !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='native_push_devices'").get()) throw new Error("Database schema lineage mismatch: native_push_devices missing");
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
  if (missing.length) throw new Error(`Database schema lineage mismatch at version ${version}: missing ${missing.join(", ")}. Use a reviewed consolidation migration on a backup; no database changes were made.`);
  assertMissionSchema(db, version >= 45);
}
