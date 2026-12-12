import { DatabaseSync } from "node:sqlite";
import { creativeDirector } from "./033-creative-director.js";
import { creativeJobs } from "./034-creative-jobs.js";
import { creativeDeliveries } from "./035-creative-deliveries.js";
import { gameProjects } from "./036-game-projects.js";
import { computeDeliveries } from "./037-compute-deliveries.js";
import { gameAssetBytes } from "./037-game-asset-bytes.js";
import { gameCheckpoints } from "./038-game-checkpoints.js";

const creativeSteps = [creativeDirector, creativeJobs, creativeDeliveries, gameProjects, computeDeliveries];
const currentCreativeSteps = [creativeDirector, creativeJobs, creativeDeliveries, gameProjects, gameAssetBytes, gameCheckpoints, computeDeliveries];
type SchemaRow = { name: string; type: string; sql: string };
const schema = (db: DatabaseSync) => db.prepare("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all() as SchemaRow[];
// Exact known DDL, not just table names. Ignore formatting whitespace, not SQL tokens.
const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();
function expected(count: number, steps = creativeSteps): SchemaRow[] {
  const scratch = new DatabaseSync(":memory:");
  try { for (const step of steps.slice(0, count)) step(scratch); return schema(scratch); }
  finally { scratch.close(); }
}
function verify(db: DatabaseSync, count: number, requireAll: boolean, steps = creativeSteps) {
  const actual = new Map(schema(db).map(row => [row.name, row]));
  for (const row of expected(count, steps)) {
    const found = actual.get(row.name);
    if ((!found && requireAll) || (found && (found.type !== row.type || normalize(found.sql) !== normalize(row.sql))))
      throw new Error("Creative schema mismatch: " + row.name);
  }
}
export function assertCompleteCreativeSchema(db: DatabaseSync): void { verify(db, creativeSteps.length, true); }
/** Additive step executed by the existing migrator transaction. Existing incompatible objects are refused. */
export function unifiedCreativeSchema(db: DatabaseSync): void {
  verify(db, creativeSteps.length, false);
  for (const step of creativeSteps) step(db);
  assertCompleteCreativeSchema(db);
}
/** Version 44 adds the two later release/product-master schemas; version 43's DDL stays unchanged. */
export function assertCompleteCurrentCreativeSchema(db: DatabaseSync): void { verify(db, currentCreativeSteps.length, true, currentCreativeSteps); }
export function unifiedCurrentCreativeSchema(db: DatabaseSync): void {
  verify(db, currentCreativeSteps.length, false, currentCreativeSteps);
  for (const step of currentCreativeSteps) step(db);
  assertCompleteCurrentCreativeSchema(db);
}
/** Explicit offline conversion preflight, not a bypass of the ordinary native startup guard. */
export function assertCreativeCopyLineage(db: DatabaseSync, version: number): void {
  if (!Number.isInteger(version) || version < 33 || version > 39) throw new Error("Unsupported creative copy version");
  const tables = new Set(schema(db).filter(row => row.type === "table").map(row => row.name));
  for (const name of ["users", "bots", "workspaces", "plans"]) if (!tables.has(name)) throw new Error("Missing common schema: " + name);
  for (const name of ["validated_facts", "fact_settings", "review_lists", "published_templates", "member_prefs", "audience_holds", "native_terminal_operations", "native_terminal_sessions", "agent_ask_receipts"])
    if (tables.has(name)) throw new Error("Mixed database lineage: " + name);
  const columns = db.prepare("PRAGMA table_info(plans)").all();
  if (columns.some(row => row.name === "shared_agents" || row.name === "meetings")) throw new Error("Mixed database lineage: plans");
  // v37 was either the older compute receipt schema or the later game assets schema.
  // Distinguish by exact DDL and presence, never by number alone.
  const steps = version === 37 && tables.has("cm07_deliveries") ? creativeSteps : currentCreativeSteps;
  verify(db, version - 32, true, steps);
  verify(db, currentCreativeSteps.length, false, currentCreativeSteps);
  const wanted = new Set(expected(version - 32, steps).map(row => row.name));
  const actual = new Set(schema(db).map(row => row.name));
  for (const row of expected(currentCreativeSteps.length, currentCreativeSteps)) if (!wanted.has(row.name) && actual.has(row.name)) throw new Error("Creative version/schema mismatch: " + row.name);
  if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Creative copy has foreign key violations");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("Creative copy failed integrity check");
}
