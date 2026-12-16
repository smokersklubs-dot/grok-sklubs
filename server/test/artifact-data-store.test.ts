import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { grant, installArtifactData, readValue, writeValue, canContribute, DATA_BYTES } from "../src/artifacts/data-store.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE pages(token TEXT PRIMARY KEY,user_id TEXT,path TEXT);
    CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
    INSERT INTO users VALUES ('a'),('b'),('v'),('x');
    INSERT INTO workspace_members VALUES ('w','a','owner'),('w','b','member'),('w','v','viewer'),('other','x','member');
    INSERT INTO pages VALUES ('one','a','artifacts/artifact-a.html'),('two','a','artifacts/artifact-b.html');
  `);
  installArtifactData(db);
  installArtifactData(db);
  return db;
}

test("artifact values have independent page and person scopes, byte quotas and revision tombstones", t => {
  const db = fixture(); t.after(() => db.close());
  const write = (revision: number, payload: string) => writeValue(db, "one", "a", "personal", revision, payload);
  assert.equal(write(0, '"é"'), "ok");
  assert.equal(write(0, '"stale insert"'), "conflict");
  assert.deepEqual(readValue(db, "one", "a", "personal"), { revision: 1, value: "é" });
  assert.equal(readValue(db, "one", "b", "personal").value, null);
  assert.equal(readValue(db, "one", "a", "shared").value, null);
  assert.equal(readValue(db, "two", "a", "personal").value, null);
  assert.equal(write(1, JSON.stringify("é".repeat(DATA_BYTES / 2))), "quota");
  assert.equal(write(1, "null"), "ok");
  assert.equal(write(1, "123"), "conflict");
  assert.equal(write(0, "123"), "conflict");
  assert.deepEqual(readValue(db, "one", "a", "personal"), { revision: 2, value: null });
});

test("sharing requires a common workspace, owner authority and compatible roles", t => {
  const db = fixture(); t.after(() => db.close());
  assert.equal(grant(db, "one", "a", "a", "editor"), false);
  assert.equal(grant(db, "one", "b", "a", "editor"), false);
  assert.equal(grant(db, "one", "a", "x", "viewer"), false);
  assert.equal(grant(db, "one", "a", "v", "editor"), false);
  assert.equal(grant(db, "one", "a", "v", "viewer"), true);
  assert.equal(canContribute("viewer"), false);
  assert.equal(canContribute("commenter"), false);
  assert.equal(canContribute("contributor"), true);
  assert.equal(canContribute("editor"), true);
  assert.equal(canContribute("owner"), true);
});

test("rotation preserves data, revocation invalidates editor grants, recreation starts empty", t => {
  const db = fixture(); t.after(() => db.close());
  grant(db, "one", "a", "b", "editor");
  writeValue(db, "one", "a", "shared", 0, "123");
  writeValue(db, "one", "b", "personal", 0, "456");
  db.exec("INSERT INTO artifact_proposals(page,author,version,text) VALUES ('one','b',1,'new'); UPDATE pages SET token='rotated' WHERE token='one'");
  assert.equal(readValue(db, "rotated", "a", "shared").value, 123);
  assert.equal(db.prepare("SELECT page FROM artifact_proposals").get()?.page, "rotated");
  const nonce = db.prepare("SELECT nonce FROM artifact_grants").get()?.nonce;
  assert.equal(grant(db, "rotated", "a", "b", "viewer"), true);
  assert.notEqual(db.prepare("SELECT nonce FROM artifact_grants").get()?.nonce, nonce);
  assert.equal(db.prepare("SELECT id FROM artifact_proposals").get(), undefined);
  assert.equal(grant(db, "rotated", "a", "b", null), true);
  assert.equal(readValue(db, "rotated", "b", "personal").value, null);
  assert.equal(readValue(db, "rotated", "a", "shared").value, 123);
  grant(db, "rotated", "a", "b", "editor");
  db.exec("DELETE FROM pages WHERE token='rotated'; INSERT INTO pages VALUES ('new','a','artifacts/artifact-a.html')");
  assert.equal(db.prepare("SELECT * FROM artifact_grants").get(), undefined);
  assert.equal(db.prepare("SELECT * FROM artifact_values").get(), undefined);
  assert.equal(readValue(db, "new", "a", "shared").value, null);
});

test("leaving or being downgraded in a workspace invalidates access even if membership later returns", t => {
  const db = fixture(); t.after(() => db.close());
  grant(db, "one", "a", "b", "editor");
  db.exec("UPDATE workspace_members SET role='viewer' WHERE user_id='b'");
  assert.equal(db.prepare("SELECT * FROM artifact_grants").get(), undefined);
  grant(db, "one", "a", "b", "viewer");
  db.exec("DELETE FROM workspace_members WHERE user_id='b'; INSERT INTO workspace_members VALUES ('w','b','member')");
  assert.equal(db.prepare("SELECT * FROM artifact_grants").get(), undefined);
  grant(db, "one", "a", "b", "contributor");
  db.exec("DELETE FROM workspace_members WHERE user_id='a'");
  assert.equal(db.prepare("SELECT * FROM artifact_grants").get(), undefined);
});
