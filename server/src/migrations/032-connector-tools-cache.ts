import type { DatabaseSync } from "node:sqlite";

/**
 * connectors.tools_cache: the last tool list an app gave (JSON `{ at, tools }`), so a bot keeps its app's tools while the
 * app is slow to answer or briefly down, and a fresh start does not wait for every app (connectors.ts).
 */
export function connectorToolsCache(db: DatabaseSync) {
  const cols = (db.prepare("PRAGMA table_info(connectors)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!cols.includes("tools_cache")) db.exec("ALTER TABLE connectors ADD COLUMN tools_cache TEXT");
}
