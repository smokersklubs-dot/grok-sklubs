import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { creationCatalogue } from "../src/creationcatalogue.ts";
import { missionsCreations } from "../src/migrations/048-missions-creations.ts";
import { pageVersions } from "../src/migrations/017-page-versions.ts";
import { setupPageHistory, rotateWorkshopLink } from "../src/pagehistory.ts";
import type { CreationSummary } from "../src/missiontypes.ts";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE bots(id TEXT PRIMARY KEY, user_id TEXT, hidden INTEGER DEFAULT 0);
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE pages(token TEXT PRIMARY KEY, title TEXT, bot_id TEXT, user_id TEXT, path TEXT, created_at INTEGER, visibility TEXT);
    CREATE TABLE creation_renders(id INTEGER PRIMARY KEY, creation_id TEXT, n INTEGER, path TEXT, kind TEXT, page_version INTEGER, page_token TEXT);
    INSERT INTO bots VALUES ('bot','a',0), ('other','b',0), ('helper','a',1);
    INSERT INTO users VALUES ('a'), ('b');
    INSERT INTO pages VALUES ('token','Échéancier','bot','a','artifacts/example.html',1,'private'),
      ('hidden','Private helper','helper','a','artifacts/internal.html',2,'private'),
      ('classic','Public website','bot','a','pages/home.html',2,'link'),
      ('outside','Private B','other','b','artifacts/example.html',3,'private');`);
  missionsCreations(db);
  pageVersions(db);
  setupPageHistory(db);
  db.exec(`INSERT INTO page_versions (bot_id,path,html,created_at)
          VALUES ('bot','artifacts/example.html','v1',1),('bot','artifacts/example.html','v2',2)`);
  const materialized: string[] = [];
  const read = (params: Record<string, string> = {}, user = "a", shared: string[] = []) =>
    creationCatalogue(db, user, shared, { catalogue: "1", ...params }, (id) => {
      materialized.push(id);
      return { id } as CreationSummary;
    });
  return { db, read, materialized };
}

test("unattached artifacts open in their bot; no extra versions, no other account or ordinary pages", () => {
  const { db, read } = fixture();
  try {
    assert.equal(read({ catalogue: "0" }).matches, 0);
    const page = read({ q: "echeancier", missionId: "none", kind: "artifact" });
    assert.equal(page.matches, 1);
    assert.equal(page.creations[0].workshopToken, "token");
    assert.equal(page.creations[0].botId, "bot");
    assert.equal(page.creations[0].versionCount, 2);
    assert.equal(page.stats.total, 1);
    db.exec("INSERT INTO creation_page_pins(version_id) VALUES(1)");
    assert.equal(read().creations[0].versionCount, 1);
    assert.equal(read({}, "a", ["other"]).stats.total, 1, "sharing a bot does not share its private artifacts");
    assert.equal(read({}, "b").creations[0].workshopToken, "outside");
    assert.equal(read({}, "stranger").stats.total, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM creation_versions").get()?.n, 0);
    db.exec("UPDATE pages SET token='rotated', visibility='link' WHERE token='token'");
    assert.equal(read({ status: "published" }).creations[0].workshopToken, "rotated");
    db.exec("DELETE FROM pages WHERE token='rotated'");
    assert.equal(read().stats.total, 0);
  } finally { db.close(); }
});

test("stable pagination and accent-insensitive search beyond 100 and 1000, with bounded materialization", () => {
  const { db, read, materialized } = fixture();
  try {
    const insert = db.prepare("INSERT INTO creations(id,bot_id,slug,title,stage,created_at,updated_at,kind,status) VALUES (?,'bot',?,?,'study',1,?,'document','draft')");
    for (let n = 0; n <= 1000; n++) {
      const id = "c" + String(n).padStart(4, "0");
      insert.run(id, id, n === 1000 ? "Édition rare" : id, n === 1000 ? 1 : 100);
    }
    const a = read({ kind: "document" });
    const b = read({ kind: "document", offset: "100" });
    assert.equal(a.matches, 1001);
    assert.equal(a.stats.total, 1002);
    assert.equal(a.creations.length, 100);
    assert.equal(a.creations.at(-1)?.id, "c0099");
    assert.equal(b.creations[0].id, "c0100");
    assert.equal(materialized.length, 200);
    assert.equal(read({ q: "EDITION", kind: "document" }).creations[0].id, "c1000");
    assert.equal(read({ offset: "1000", kind: "document" }).creations[0].id, "c1000");
    assert.equal(read({ q: "échéancier" }).creations[0].workshopToken, "token");
    assert.equal(read({ period: "day" }).matches, 0);
    assert.equal(read({ q: "edition" }, "b").matches, 0);
    assert.equal(read({ q: "edition" }, "b", ["bot"]).matches, 1);
    assert.equal(read({ limit: "999" }).creations.length, 200);
  } finally { db.close(); }
});

test("mission links and pinned pages survive catalogue projection without duplicate cards", () => {
  const { db, read } = fixture();
  try {
    db.exec(`INSERT INTO missions (id,user_id,created_by,title,created_at,updated_at) VALUES ('m','a','a','Mission',2,2);
      INSERT INTO work_links (object_kind,object_id,kind,ref,created_at) VALUES ('mission','m','page','token',2)`);
    assert.equal(read({ missionId: "m" }).creations[0].workshopToken, "token");
    assert.equal(read({ missionId: "none" }).matches, 0);
    assert.ok(rotateWorkshopLink(db, "a", "token", "changed"));
    assert.equal(read({ missionId: "m" }).creations[0].workshopToken, "changed");
    db.exec(`INSERT INTO creations (id,bot_id,slug,title,stage,created_at,updated_at,mission_id) VALUES ('cre','bot','example','Project','ready',1,3,'m');
      INSERT INTO creation_renders VALUES(1,'cre',1,'artifacts/example.html','page',2,'token')`);
    assert.deepEqual(read().creations.map((c) => c.id), ["cre"]);
    db.exec(`INSERT INTO creation_versions(id,creation_id,n,author_kind,author_id,created_at,files)
      VALUES ('v','cre',1,'bot','bot',2,'[{"kind":"page","path":"artifacts/example.html","pageVersion":2,"pageToken":"token"}]');
      UPDATE creations SET current_version_id='v', kind='page' WHERE id='cre';
      UPDATE pages SET token='new' WHERE token='changed'`);
    assert.deepEqual(read({ q: "echeancier", kind: "artifact" }).creations.map((c) => c.id), ["cre"]);
    assert.equal(read().stats.total, 1);
    db.exec("UPDATE pages SET created_at=5 WHERE token='new'");
    assert.equal(read().stats.total, 2, "a new page reusing an old path does not disappear");
    db.exec("UPDATE pages SET created_at=1 WHERE token='new'; DELETE FROM page_versions WHERE id=2");
    assert.equal(read().stats.total, 2, "a stale creation reference does not hide a live artifact");
  } finally { db.close(); }
});

test("Pixel Close groups filter before pagination and expose full-scope counts", () => {
  const { db, read } = fixture();
  try {
    const insert = db.prepare("INSERT INTO creations(id,bot_id,slug,title,stage,created_at,updated_at,kind,status) VALUES (?,'bot',?,?,'study',1,?,?,'draft')");
    for (let i=0;i<110;i++) insert.run(`doc${i}`,`doc${i}`,`Document ${i}`,100+i,"document");
    insert.run("image","image","Image",1,"image");
    const pages = read({group:"pages", limit:"1"});
    assert.equal(pages.matches,1);
    assert.equal(pages.creations[0].workshopToken,"token");
    assert.deepEqual(pages.stats.groups,{all:112,pages:1,documents:110,visuals:1});
    assert.equal(read({group:"visuals",limit:"1"}).creations[0].id,"image");
    assert.equal(read({group:"documents",offset:"100",limit:"100"}).creations.length,10);
    assert.equal(read({group:"pages"},"b").stats.groups?.pages,1);
  } finally { db.close(); }
});
