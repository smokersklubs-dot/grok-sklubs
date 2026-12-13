import type { DatabaseSync } from "node:sqlite";
export function missionPlans(db:DatabaseSync){
 db.exec(`
 CREATE TABLE IF NOT EXISTS ma03_plan (
  board TEXT PRIMARY KEY REFERENCES ma03_boards(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS ma03_tasks (
  board TEXT NOT NULL REFERENCES ma03_plan(board) ON DELETE CASCADE,
  task TEXT NOT NULL, bot TEXT NOT NULL, message TEXT NOT NULL, dependencies TEXT NOT NULL,
  state TEXT NOT NULL, queue_id INTEGER, dispatched INTEGER, evidence INTEGER,
  PRIMARY KEY(board,task)
 );
 CREATE INDEX IF NOT EXISTS ma03_tasks_queue ON ma03_tasks(queue_id);
 `);
}
