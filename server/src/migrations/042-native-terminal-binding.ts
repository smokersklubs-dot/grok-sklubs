import type { DatabaseSync } from "node:sqlite";

/** Legacy sessions cannot be authenticated against the original profile; close/recreate them. */
export function bindNativeTerminalSessions(db: DatabaseSync) {
  const columns = db.prepare("PRAGMA table_info(native_terminal_sessions)").all() as {name:string}[];
  if (!columns.some(c => c.name === "launch_binding")) {
    db.exec("ALTER TABLE native_terminal_sessions ADD COLUMN launch_binding TEXT");
  }
}
