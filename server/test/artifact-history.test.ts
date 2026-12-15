import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { pageVersions } from "../src/migrations/017-page-versions.ts";
import { missionsCreations } from "../src/migrations/048-missions-creations.ts";
import { PAGE_RENDER_LIMIT, pageVersionPinned, pinnedPageToken, prunePageHistory, resolveCreationPage, rotateWorkshopLink, setupPageHistory, workshopToken } from "../src/pagehistory.ts";

const dataDir = mkdtempSync(join(tmpdir(), "sklubot-art-history-"));
process.env.DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const old = "first-public-token", next = "second-public-token", latest = "third-public-token";
const path = "artifacts/demo.html";
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE bots(id TEXT PRIMARY KEY);
    CREATE TABLE pages(token TEXT PRIMARY KEY,user_id TEXT,bot_id TEXT,path TEXT,created_at INTEGER);
    INSERT INTO bots VALUES('b'),('other');
    INSERT INTO users VALUES('u'),('outsider');
    CREATE TABLE creation_renders(creation_id TEXT,kind TEXT,path TEXT,page_token TEXT,page_version INTEGER);
  `);
  db.prepare("INSERT INTO pages VALUES(?,'u','b',?,1)").run(old, path);
  pageVersions(db);
  missionsCreations(db);
  setupPageHistory(db);
  db.exec("INSERT INTO creations(id,bot_id,slug,title,stage,created_at,updated_at) VALUES('c','b','demo','Demo','build',1,1)");
  const save = (n: number) => db.prepare("INSERT INTO page_versions(bot_id,path,html,files,created_at) VALUES('b',?,?,?,?)")
    .run(path, "v" + n, JSON.stringify([{ file: "a.css", content: "v" + n }]), n);
  const pin = (n: number) => db.prepare("INSERT INTO creation_renders VALUES('c','page',?,?,?)").run(path, old, n);
  const active = () => db.prepare("SELECT count(*) AS n FROM page_versions WHERE id NOT IN (SELECT version_id FROM creation_page_pins)").get()!.n;
  return { db, save, pin, active };
}

for (const limit of [5, 20]) test("ART-01: render and immutable version outlive " + limit + " workshop slots without widening the history", () => {
  const { db, save, pin, active } = fixture();
  try {
    save(1); pin(1); save(2);
    const files = JSON.stringify([{ kind: "page", path, pageToken: old, pageVersion: 2 }]);
    db.prepare(`INSERT INTO creation_versions(id,creation_id,n,author_kind,author_id,files,created_at)
      VALUES('v','c',1,'user','u',?,2)`).run(files);
    for (let n = 3; n <= limit + 3; n++) {
      save(n);
      prunePageHistory(db, "b", path, limit);
    }
    assert.equal(active(), limit);
    assert.equal(pageVersionPinned(db, "b", path, 1), true);
    assert.equal(pageVersionPinned(db, "b", path, 2), true);
    assert.equal(pageVersionPinned(db, "other", path, 2), false);
    assert.equal(db.prepare("SELECT html FROM page_versions WHERE id=1").get()?.html, "v1");
    assert.equal(db.prepare("SELECT html FROM page_versions WHERE id=2").get()?.html, "v2");
    assert.equal(db.prepare("SELECT html FROM page_versions WHERE id=3").get(), undefined);
    assert.equal(pinnedPageToken(db, "u", "b", path, 1), old);
    assert.equal(pinnedPageToken(db, "outsider", "b", path, 1), null);
    db.exec("DELETE FROM creation_renders");
    save(limit + 4);
    prunePageHistory(db, "b", path, limit);
    assert.equal(active(), limit);
    assert.equal(pinnedPageToken(db, "u", "b", path, 1), null);
    assert.equal(pinnedPageToken(db, "u", "b", path, 2), old);
    assert.equal(db.prepare("SELECT files FROM creation_versions").get()!.files, files);
  } finally { db.close(); }
});

test("ART-01: pinned overflow has its own cap and another bot cannot pin this page", () => {
  const { db, save, pin, active } = fixture();
  try {
    for (let i=1; i<=PAGE_RENDER_LIMIT+6; i++) {
      save(i); pin(i);
      prunePageHistory(db, "b", path, 5);
    }
    assert.equal(active(), 5);
    assert.equal(db.prepare("SELECT count(*) AS n FROM creation_page_pins").get()!.n, PAGE_RENDER_LIMIT);
    assert.equal(pinnedPageToken(db, "u", "b", path, 1), null);
    db.exec("UPDATE creations SET bot_id='other'");
    save(47); prunePageHistory(db, "b", path, 5);
    assert.equal(db.prepare("SELECT count(*) AS n FROM creation_page_pins").get()!.n, 0);
    assert.equal(active(), 5);
  } finally { db.close(); }
});

test("ART-01: only the owner can reopen a rotated workshop, with no change to immutable file references", () => {
  const { db, save } = fixture();
  try {
    save(1);
    const file = { kind:"page" as const, path, pageToken:old, pageVersion:1, bytes:10, name:"demo", digest:null };
    assert.equal(rotateWorkshopLink(db, "outsider", old, next), false);
    assert.equal(rotateWorkshopLink(db, "u", old, next), true);
    assert.equal(rotateWorkshopLink(db, "u", next, latest), true);
    assert.equal(workshopToken(db, "u", old), latest);
    assert.equal(workshopToken(db, "u", next), latest);
    assert.equal(workshopToken(db, "outsider", old), null);
    assert.equal(db.prepare("SELECT 1 FROM pages WHERE token IN (?,?)").get(old, next), undefined);
    assert.equal(resolveCreationPage(db, "u", "b", file).pageToken, latest);
    assert.equal(resolveCreationPage(db, undefined, "b", file).pageToken, undefined);
    assert.equal(resolveCreationPage(db, "u", "other", file).pageToken, undefined);
    assert.equal(resolveCreationPage(db, "outsider", "b", file).pageToken, undefined);
    assert.equal(resolveCreationPage(db, "u", "b", { ...file, path: "other" }).pageToken, undefined);
    assert.equal(file.pageToken, old);
    db.exec("DELETE FROM pages");
    assert.equal(workshopToken(db, "u", old), null);
    db.prepare("INSERT INTO pages VALUES(?,'u','b',?,100)").run("different-page",path);
    assert.equal(resolveCreationPage(db, "u", "b", file).available, false);
  } finally { db.close(); }
});

test("ART-01: an active invite follows rotation but never grants the owner's workshop alias", async () => {
  const { grant, installArtifactData } = await import("../src/artifacts/data-store.ts");
  const { db, save } = fixture();
  try {
    save(1);
    db.exec(`CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
      INSERT INTO workspace_members VALUES('w','u','owner'),('w','outsider','member');`);
    installArtifactData(db);
    assert.equal(grant(db, old, "u", "outsider", "editor"), true);
    assert.equal(rotateWorkshopLink(db, "u", old, next), true);
    assert.equal(workshopToken(db, "outsider", old), null);
    assert.equal(pinnedPageToken(db, "outsider", "b", path, 1), null);
    const invited = db.prepare("SELECT member FROM artifact_grants WHERE page=?");
    assert.equal(invited.get(old), undefined);
    assert.equal(invited.get(next)?.member, "outsider");
    assert.equal(grant(db, next, "u", "outsider", null), true);
    assert.equal(invited.get(next), undefined);
    assert.equal(workshopToken(db, "u", old), next);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
