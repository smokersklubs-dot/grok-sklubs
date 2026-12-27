import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";

// Actual SQLite file in a temporary directory, never the application's data directory.
const dir = mkdtempSync(path.join(tmpdir(), "ollobu-art-storage-"));
process.env.DATA_DIR = dir;
const { installArtifactData, putRecord, getRecord, deleteRecord, exportRecords, savedDataNote, grant } = await import("../src/artifacts/data-store.js");
const { standaloneAppId, withStandaloneRuntime } = await import("../src/artifacts/standalone-runtime.js");

// The actual storage functions depend only on these existing root tables and their foreign keys.
test("ART-10/11: valid prototype-like collection names export, persist and survive a code change; guest revocation cascades", () => {
  const file = path.join(dir, "data-test.sqlite");
  let db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE users(id TEXT PRIMARY KEY);
      CREATE TABLE pages(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,path TEXT NOT NULL);
      CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
      INSERT INTO users VALUES ('owner'),('guest');
      INSERT INTO pages VALUES ('one','owner','artifacts/example');
      INSERT INTO workspace_members VALUES ('w','owner','owner'),('w','guest','member');`);
    installArtifactData(db);
    db.exec("BEGIN IMMEDIATE");
    const base = { page: "one", principal: "owner", scope: "personal" as const };
    for (const [collection, total] of [["constructor", 42], ["toString", 18]] as const) {
      assert.deepEqual(putRecord(db, { ...base, collection }, "q1", 0, JSON.stringify({ total })), { status: "ok", revision: 1 });
    }
    assert.equal(grant(db, "one", "owner", "guest", "editor"), true);
    assert.deepEqual(putRecord(db, { ...base, principal: "guest", collection: "constructor" }, "q1", 0, '{"total":9}'), { status: "ok", revision: 1 });
    db.exec("COMMIT");
    db.close();
    db = new DatabaseSync(file);
    db.exec("PRAGMA foreign_keys=ON");
    const backup = JSON.parse(JSON.stringify(exportRecords(db, "one", "owner", "personal")));
    assert.equal(backup.constructor[0].value.total, 42);
    assert.equal(backup.toString[0].value.total, 18);
    assert.match(savedDataNote(db, "one", ["records('constructor')"]), /"toString"/);
    assert.equal(getRecord(db, { ...base, collection: "constructor" }, "q1")?.revision, 1);
    assert.equal(grant(db, "one", "owner", "guest", null), true);
    assert.equal(getRecord(db, { ...base, principal: "guest", collection: "constructor" }, "q1"), null);
    assert.equal(getRecord(db, { ...base, collection: "constructor" }, "q1")?.revision, 1);
  } finally { db.close(); }
});

function standalone(which: string, full = false) {
  const id = standaloneAppId("test-bot", which);
  const occupied = full ? 50_000 : 0;
  const data = new Map<string, string>();
  const window = { localStorage: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, String(v)),
    removeItem: (k: string) => data.delete(k),
    key: (i: number) => i < occupied ? `sklubot:${id}:r/personal/test/q${i}` : [...data.keys()][i - occupied] ?? null,
    get length() { return occupied + data.size; },
  } };
  const html = withStandaloneRuntime("<!doctype html><html></html>", id);
  const script = /<script data-sklubot-standalone>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  vm.runInNewContext(script, { window, TextEncoder, crypto: globalThis.crypto });
  return (window as unknown as { sklubot: {
    exportData(): Promise<any>; importData(v: unknown): Promise<any>; load(): Promise<{value:unknown;revision:number}>; records(name: string): { create(v: unknown, id: string): Promise<any>; get(id: string): Promise<any>; update(id:string,value:unknown,revision:number):Promise<any>; remove(id:string,revision:number):Promise<any> }; ask(): Promise<unknown>;
  } }).sklubot;
}

test("ART-14: standalone exports prototype-like collection names, imports without overwriting duplicate ids, rejects invalid format", async () => {
  const source = standalone("source");
  await source.records("constructor").create({ total: 42 }, "q1");
  await source.records("toString").create({ total: 18 }, "q2");
  const backup = JSON.parse(JSON.stringify(await source.exportData()));
  assert.equal(backup.collections.personal.constructor[0].value.total, 42);
  assert.equal(backup.collections.personal.toString[0].value.total, 18);
  backup.collections.personal.constructor.push({ id: "q1", value: { total: 999 } });
  const target = standalone("target");
  const imported = await target.importData(backup);
  assert.equal(imported.added, 2);
  assert.equal(imported.skipped, 1);
  assert.equal((await target.records("constructor").get("q1")).value.total, 42);
  assert.equal((await target.importData(backup)).added, 0);
  await assert.rejects(target.importData({ format: "unexpected", collections: backup.collections }), /invalid/);
  await assert.rejects(target.ask(), /unavailable/);
  const records = standalone("records-backup");
  assert.equal((await records.importData({ format: "sklubot-records-1", scope: "personal", collections: backup.collections.personal })).added, 2);
});

test("ART-14: importing beyond the scope quota fails before writing any value", async () => {
  const full = standalone("full", true);
  await assert.rejects(full.importData({ format: "sklubot-standalone-1", values: { personal: { value: 1 } }, collections: { personal: { quotes: [{ id: "new", value: 2 }] } } }), /quota/);
  await assert.rejects(full.records("quotes").get("new"), /missing/);
  assert.equal((await full.load()).value, null);
});


test("ART-10/11: a deleted record id cannot be silently edited or deleted by an older revision after reopening", () => {
  const file = path.join(dir, "record-generation.sqlite");
  let db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE users(id TEXT PRIMARY KEY);
      CREATE TABLE pages(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,path TEXT NOT NULL);
      CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
      INSERT INTO users VALUES ('owner'),('guest');
      INSERT INTO pages VALUES ('one','owner','artifacts/example');
      INSERT INTO workspace_members VALUES ('w','owner','owner'),('w','guest','member');`);
    installArtifactData(db);
    const k = { page:"one", principal:"owner", scope:"personal" as const, collection:"quotes" };
    assert.deepEqual(putRecord(db,k,"q1",0,"1"),{status:"ok",revision:1});
    assert.equal(deleteRecord(db,k,"q1",1),"ok");
    db.close(); db = new DatabaseSync(file); db.exec("PRAGMA foreign_keys=ON"); installArtifactData(db);
    assert.deepEqual(putRecord(db,k,"q1",0,"235"),{status:"ok",revision:2});
    assert.equal(putRecord(db,k,"q1",1,"999").status,"conflict");
    assert.equal(deleteRecord(db,k,"q1",1),"conflict");
    assert.equal(getRecord(db,k,"q1")?.value,235);
    db.exec("BEGIN IMMEDIATE");
    assert.equal(deleteRecord(db,k,"q1",2),"ok");
    db.exec("ROLLBACK");
    assert.equal(getRecord(db,k,"q1")?.revision,2);
    assert.equal(putRecord(db,{...k,scope:"shared"},"q1",0,"1").status,"ok");
    const g={...k,principal:"guest"};
    assert.ok(grant(db,"one","owner","guest","editor"));
    assert.deepEqual(putRecord(db,g,"mine",0,"1"),{status:"ok",revision:1});
    assert.ok(grant(db,"one","owner","guest",null));
    assert.equal(getRecord(db,g,"mine"),null);
    assert.ok(grant(db,"one","owner","guest","editor"));
    assert.deepEqual(putRecord(db,g,"mine",0,"2"),{status:"ok",revision:2});
    assert.equal(deleteRecord(db,g,"mine",1),"conflict");
    db.exec("UPDATE pages SET token='new' WHERE token='one'");
    assert.equal(deleteRecord(db,{...k,page:"new"},"q1",2),"ok");
    assert.deepEqual(putRecord(db,{...k,page:"new"},"q1",0,"3"),{status:"ok",revision:3});
    db.exec("DELETE FROM pages WHERE token='new'");
    assert.equal(Number(db.prepare("SELECT count(*) n FROM artifact_record_epochs").get()?.n),0);
  } finally { db.close(); }
});

test("ART-14: local delete and import never revive an old record revision", async () => {
  const source=standalone("generation"), quotes=source.records("quotes");
  const old=await quotes.create({total:1},"q1");
  await quotes.remove("q1",old.revision);
  const next=await quotes.create({total:235},"q1");
  assert.ok(next.revision>old.revision);
  await assert.rejects(quotes.update("q1",{total:999},old.revision),/conflict/);
  await assert.rejects(quotes.remove("q1",old.revision),/conflict/);
  assert.equal((await quotes.get("q1")).value.total,235);
  await quotes.remove("q1",next.revision);
  assert.equal((await source.importData({format:"sklubot-records-1",scope:"personal",collections:{quotes:[{id:"q1",value:{total:237}}]}})).added,1);
  assert.ok((await quotes.get("q1")).revision>next.revision);
  await assert.rejects(quotes.update("q1",{total:999},next.revision),/conflict/);
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
