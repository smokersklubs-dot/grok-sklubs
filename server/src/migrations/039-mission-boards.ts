import type { DatabaseSync } from "node:sqlite";
export function missionBoards(db: DatabaseSync) {
 db.exec(`
 CREATE TABLE IF NOT EXISTS ma03_boards (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lead TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, title TEXT NOT NULL,
  created INTEGER NOT NULL, closed INTEGER
 );
 CREATE INDEX IF NOT EXISTS ma03_boards_owner ON ma03_boards(owner);
 CREATE TABLE IF NOT EXISTS ma03_members (
  board TEXT NOT NULL REFERENCES ma03_boards(id) ON DELETE CASCADE,
  bot TEXT NOT NULL, generation INTEGER NOT NULL,
  PRIMARY KEY(board,bot)
 );
 CREATE TABLE IF NOT EXISTS ma03_entries (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, board TEXT NOT NULL REFERENCES ma03_boards(id) ON DELETE CASCADE,
  author TEXT NOT NULL, idem TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
  tainted INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE(board,author,idem)
 );
 CREATE INDEX IF NOT EXISTS ma03_entries_board ON ma03_entries(board,seq);
 `);
}
