import type {DatabaseSync} from "node:sqlite";
export function creativeDirector(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS creative_director_projects (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL, thread INTEGER NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>=1), state_enc TEXT NOT NULL,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS creative_director_scope ON creative_director_projects(user_id,bot_id,generation,thread);`);
}
