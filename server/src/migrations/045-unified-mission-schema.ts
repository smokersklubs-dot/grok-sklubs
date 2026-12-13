import { DatabaseSync } from "node:sqlite";
import { missionBoards } from "./039-mission-boards.js";
import { missionPlans } from "./040-mission-plans.js";
import { missionReporting } from "./041-mission-reporting.js";
import { missionReportReceipts } from "./042-mission-report-receipts.js";

// FIN03: reuse the existing MA03 DDL without reassigning the qualified native V39–44 stamps.
const missionSteps = [missionBoards, missionPlans, missionReporting, missionReportReceipts];
type MissionSchemaRow = { name: string; type: string; sql: string };
const missionObjects = (db: DatabaseSync) => db.prepare("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND (substr(lower(name),1,5)='ma03_' OR substr(lower(tbl_name),1,5)='ma03_')").all() as MissionSchemaRow[];
const normalizeMissionDdl = (sql: string) => sql.replace(/\s+/g, " ").trim();
/** Read-only preflight: exact known DDL, not just a version stamp or a table name. */
export function assertMissionSchema(db: DatabaseSync, complete: boolean): void {
  const scratch = new DatabaseSync(":memory:");
  let expected: MissionSchemaRow[];
  try { for (const step of missionSteps) step(scratch); expected = missionObjects(scratch); }
  finally { scratch.close(); }
  const wanted = new Map(expected.map(row => [row.name, row]));
  const actual = new Map(missionObjects(db).map(row => [row.name, row]));
  for (const row of actual.values()) {
    const known = wanted.get(row.name);
    if (!known || row.type !== known.type || normalizeMissionDdl(row.sql) !== normalizeMissionDdl(known.sql))
      throw new Error("Mission schema mismatch: " + row.name);
  }
  if (complete) for (const row of expected) if (!actual.has(row.name)) throw new Error("Mission schema missing: " + row.name);
}
/** Additive native V45 step, executed inside the existing migration transaction. */
export function unifiedMissionSchema(db: DatabaseSync): void {
  assertMissionSchema(db, false);
  for (const step of missionSteps) step(db);
  assertMissionSchema(db, true);
}
