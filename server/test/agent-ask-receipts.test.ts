import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentAskReceipts, addAskHistoryAck } from "../src/migrations/040-agent-ask-receipts.js";
import { addAskRecovery } from "../src/migrations/041-agent-ask-recovery.js";
import { hasAskReceipt, recordAskReceipt, markAskHistoryStored, stageAskRecovery, pendingAskRecoveries, iteratePendingAskRecoveries, finishAskRecovery, AskReceiptConflict, type AskReceiptScope } from "../src/agent/ask-receipts.js";

const scope: AskReceiptScope = { userId:"u1", askId:"ask-1", askerId:"a", responderId:"b", askerGeneration:1, responderGeneration:1 };
function fixture(run: (db: DatabaseSync, file: string) => void) {
  const dir = mkdtempSync(join(tmpdir(),"ask-receipt-")), file = join(dir,"db.sqlite");
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY,user_id TEXT,generation INTEGER,kind TEXT,hidden INTEGER DEFAULT 0); CREATE TABLE private_bots(bot_id TEXT PRIMARY KEY); CREATE TABLE bot_shares(bot_id TEXT PRIMARY KEY); CREATE TABLE bot_queue(id INTEGER PRIMARY KEY,bot_id TEXT); INSERT INTO users VALUES('u1'),('u2'); INSERT INTO bots(id,user_id,generation,kind) VALUES('a','u1',1,'agent'),('b','u1',1,'agent'),('c','u2',1,'agent');");
    agentAskReceipts(db);
    addAskHistoryAck(db);
    addAskRecovery(db);
    run(db,file);
  } finally { db.close(); rmSync(dir,{recursive:true,force:true}); }
}
test("a persisted receipt rejects repeats after reopening and contains no payload",()=>fixture((db,file)=>{
  recordAskReceipt(db,scope,"live_offered");
  const peer = new DatabaseSync(file);
  try {
    assert.equal(hasAskReceipt(peer,scope),true);
    assert.throws(()=>recordAskReceipt(peer,scope,"no_reply"),AskReceiptConflict);
    assert.equal(peer.prepare("SELECT disposition FROM agent_ask_receipts").get()?.disposition,"live_offered");
  } finally {peer.close();}
}));
test("foreign accounts, stale generations and unrelated queue ids are refused",()=>fixture(db=>{
  assert.throws(()=>recordAskReceipt(db,{...scope,responderId:"c"},"no_reply"),AskReceiptConflict);
  assert.throws(()=>recordAskReceipt(db,{...scope,askerGeneration:2},"no_reply"),AskReceiptConflict);
  assert.throws(()=>recordAskReceipt(db,{...scope,responderGeneration:2},"no_reply"),AskReceiptConflict);
  db.exec("INSERT INTO bot_queue VALUES(1,'b')");
  assert.throws(()=>recordAskReceipt(db,scope,"queued",1),AskReceiptConflict);
  assert.equal(hasAskReceipt(db,scope),false);
}));
test("duplicate receipt rolls back the second queue insert in the same transaction",()=>fixture(db=>{
  db.exec("BEGIN IMMEDIATE; INSERT INTO bot_queue VALUES(1,'a')");
  recordAskReceipt(db,scope,"queued",1);
  db.exec("COMMIT; BEGIN IMMEDIATE; INSERT INTO bot_queue VALUES(2,'a')");
  assert.throws(()=>recordAskReceipt(db,scope,"queued",2),AskReceiptConflict);
  db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bot_queue").get()?.n,1);
  assert.equal(db.prepare("SELECT queue_id FROM agent_ask_receipts").get()?.queue_id,1);
}));

test("live offer is not an ACK; only a scoped caller history transaction may mark it",()=>fixture(db=>{
  recordAskReceipt(db,scope,"live_offered");
  const stamp=()=>db.prepare("SELECT history_stored_at FROM agent_ask_receipts").get()?.history_stored_at;
  assert.equal(stamp(),null);
  assert.equal(markAskHistoryStored(db,{...scope,userId:"u2"}),false);
  assert.equal(markAskHistoryStored(db,{...scope,askerGeneration:2}),false);
  db.exec("BEGIN IMMEDIATE");
  assert.equal(markAskHistoryStored(db,scope),true);
  db.exec("ROLLBACK");
  assert.equal(stamp(),null);
  db.exec("BEGIN IMMEDIATE");
  assert.equal(markAskHistoryStored(db,scope),true);
  db.exec("COMMIT");
  const first=stamp();
  assert.equal(typeof first,"number");
  assert.equal(markAskHistoryStored(db,scope),false);
  assert.equal(stamp(),first);
  addAskHistoryAck(db);
  assert.equal(stamp(),first);
}));
test("queued and stale caller receipts cannot be marked as a live history ACK",()=>fixture(db=>{
  db.exec("INSERT INTO bot_queue VALUES(1,'a')");
  recordAskReceipt(db,scope,"queued",1);
  assert.equal(markAskHistoryStored(db,scope),false);
  const next={...scope,askId:"live2"};
  recordAskReceipt(db,next,"live_offered");
  db.exec("UPDATE bots SET generation=2 WHERE id='a'");
  assert.equal(markAskHistoryStored(db,next),false);
}));

test("committed history ACK survives reopen; a second connection cannot overwrite it",()=>fixture((db,file)=>{
  recordAskReceipt(db,scope,"live_offered");
  db.exec("BEGIN IMMEDIATE");
  assert.equal(markAskHistoryStored(db,scope),true);
  db.exec("COMMIT");
  const first=db.prepare("SELECT history_stored_at FROM agent_ask_receipts").get()?.history_stored_at;
  const peer=new DatabaseSync(file);
  try {
    assert.equal(peer.prepare("SELECT history_stored_at FROM agent_ask_receipts").get()?.history_stored_at,first);
    assert.equal(markAskHistoryStored(peer,scope),false);
    assert.equal(peer.prepare("SELECT history_stored_at FROM agent_ask_receipts").get()?.history_stored_at,first);
  } finally {peer.close();}
}));
test("identical ask IDs are isolated by account and ACK requires the original responder scope",()=>fixture(db=>{
  db.exec("INSERT INTO bots(id,user_id,generation,kind) VALUES('d','u2',1,'agent'); INSERT INTO bots(id,user_id,generation,kind) VALUES('e','u1',1,'agent')");
  const foreign={...scope,userId:"u2",askerId:"c",responderId:"d"};
  recordAskReceipt(db,scope,"live_offered");
  assert.equal(hasAskReceipt(db,foreign),false);
  recordAskReceipt(db,foreign,"live_offered");
  assert.equal(markAskHistoryStored(db,{...scope,responderId:"e"}),false);
  assert.equal(markAskHistoryStored(db,{...scope,responderGeneration:2}),false);
  assert.equal(markAskHistoryStored(db,foreign),true);
  assert.equal(db.prepare("SELECT history_stored_at FROM agent_ask_receipts WHERE user_id='u1'").get()?.history_stored_at,null);
  assert.equal(markAskHistoryStored(db,scope),true);
}));

test("temporary reply survives reopening, one recovery wins, and staged content is cleared",()=>fixture((db,file)=>{
  recordAskReceipt(db,scope,"live_offered");
  assert.equal(stageAskRecovery(db,scope,"scrubbed result"),true);
  const peer = new DatabaseSync(file);
  try {
    assert.equal(pendingAskRecoveries(peer)[0].recoveryText,"scrubbed result");
    assert.equal(finishAskRecovery(peer,scope,"notice"),true);
    assert.equal(finishAskRecovery(db,scope,"notice"),false);
    assert.deepEqual(pendingAskRecoveries(db),[]);
    assert.equal(db.prepare("SELECT recovery_text FROM agent_ask_receipts").get()?.recovery_text,null);
  } finally {peer.close();}
}));
test("confirmation clears the temporary result; recovery cannot override ACK",()=>fixture(db=>{
  recordAskReceipt(db,scope,"live_offered");
  assert.equal(stageAskRecovery(db,scope,"result"),true);
  assert.equal(markAskHistoryStored(db,scope),true);
  assert.equal(finishAskRecovery(db,scope,"notice"),false);
  assert.deepEqual(pendingAskRecoveries(db),[]);
  assert.equal(db.prepare("SELECT recovery_text FROM agent_ask_receipts").get()?.recovery_text,null);
}));
test("private, shared, hidden and stale agents cannot stage or restore a reply",()=>fixture(db=>{
  recordAskReceipt(db,scope,"live_offered");
  db.exec("INSERT INTO private_bots VALUES('b')");
  assert.equal(stageAskRecovery(db,scope,"private"),false);
  db.exec("DELETE FROM private_bots; INSERT INTO bot_shares VALUES('a')");
  assert.equal(stageAskRecovery(db,scope,"shared"),false);
  db.exec("DELETE FROM bot_shares; UPDATE bots SET hidden=1 WHERE id='b'");
  assert.equal(stageAskRecovery(db,scope,"hidden"),false);
  db.exec("UPDATE bots SET hidden=0 WHERE id='b'");
  assert.equal(stageAskRecovery(db,scope,"allowed"),true);
  db.exec("UPDATE bots SET generation=2 WHERE id='a'");
  assert.equal(finishAskRecovery(db,scope,"notice"),false);
  assert.equal(finishAskRecovery(db,scope,"unavailable"),true);
  assert.equal(db.prepare("SELECT recovery_text FROM agent_ask_receipts").get()?.recovery_text,null);
}));
test("a rolled-back notice recovery stays pending and an oversized result is bounded",()=>fixture(db=>{
  recordAskReceipt(db,scope,"live_offered");
  assert.equal(stageAskRecovery(db,scope,"x".repeat(20000)),true);
  assert.ok(pendingAskRecoveries(db)[0].recoveryText!.length<=12000);
  db.exec("BEGIN IMMEDIATE");
  assert.equal(finishAskRecovery(db,scope,"notice"),true);
  db.exec("ROLLBACK");
  assert.equal(pendingAskRecoveries(db).length,1);
  addAskRecovery(db);
  assert.equal(pendingAskRecoveries(db).length,1);
}));

test("cold-start scan reaches later replies despite deferred rows and identical timestamps",()=>fixture(db=>{
  for (const askId of ["a","b","c","d","e"]) recordAskReceipt(db,{...scope,askId},"live_offered");
  db.exec("UPDATE agent_ask_receipts SET created_at=1");
  const seen:string[]=[];
  for (const receipt of iteratePendingAskRecoveries(db,2)) {
    seen.push(receipt.askId);
    // Simulate paused batches still owning the first page; finalize only later receipts.
    if (receipt.askId > "b") assert.equal(finishAskRecovery(db,receipt,"unavailable"),true);
  }
  assert.deepEqual(seen,["a","b","c","d","e"]);
  assert.deepEqual(pendingAskRecoveries(db).map(r=>r.askId),["a","b"]);
}));
test("keyset scan distinguishes accounts with same ask ID and tied creation times",()=>fixture(db=>{
  db.exec("INSERT INTO bots(id,user_id,generation,kind) VALUES('d','u2',1,'agent')");
  recordAskReceipt(db,scope,"live_offered");
  recordAskReceipt(db,{...scope,userId:"u2",askerId:"c",responderId:"d"},"live_offered");
  db.exec("UPDATE agent_ask_receipts SET created_at=1");
  assert.deepEqual([...iteratePendingAskRecoveries(db,1)].map(r=>r.userId),["u1","u2"]);
}));
