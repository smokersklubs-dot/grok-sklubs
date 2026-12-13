import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ASK_RECOVERY_TTL_MS, ASK_RECOVERY_SWEEP_LIMIT, askRecoveryEligible, askRecoveryFresh, askRecoveryWindow, purgeAskRecoveryText } from "../src/agent/ask-recovery-retention.js";

const now = 2 * ASK_RECOVERY_TTL_MS;
function fixture(run: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE bots(id TEXT PRIMARY KEY,user_id TEXT,generation INTEGER,kind TEXT,hidden INTEGER);
      CREATE TABLE private_bots(bot_id TEXT PRIMARY KEY); CREATE TABLE bot_shares(bot_id TEXT PRIMARY KEY);
      CREATE TABLE agent_ask_receipts(user_id TEXT,ask_id TEXT,asker_id TEXT,responder_id TEXT,
        asker_generation INTEGER,responder_generation INTEGER,created_at INTEGER,recovery_text TEXT,
        history_stored_at INTEGER, recovery_checked_at INTEGER, PRIMARY KEY(user_id,ask_id));
      INSERT INTO bots VALUES('a','u1',1,'agent',0),('b','u1',1,'agent',0),('c','u2',1,'agent',0),('d','u2',1,'agent',0);`);
    run(db);
  } finally { db.close(); }
}
function add(db: DatabaseSync, id: string, createdAt: number, user = "u1", asker = "a", responder = "b") {
  db.prepare("INSERT INTO agent_ask_receipts VALUES(?,?,?,?,1,1,?,'fixture',NULL,NULL)").run(user,id,asker,responder,createdAt);
}
const payload = (db: DatabaseSync, id: string, user = "u1") => db.prepare("SELECT recovery_text FROM agent_ask_receipts WHERE user_id=? AND ask_id=?").get(user,id)?.recovery_text;

test("expire at 24 hours, refuse future timestamps, retain fresh data and receipt identity",()=>fixture(db=>{
  add(db,"expired",now-ASK_RECOVERY_TTL_MS); add(db,"fresh",now-ASK_RECOVERY_TTL_MS+1); add(db,"future",now+1);
  assert.equal(purgeAskRecoveryText(db,now),2);
  assert.equal(payload(db,"expired"),null); assert.equal(payload(db,"future"),null); assert.equal(payload(db,"fresh"),"fixture");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM agent_ask_receipts").get()?.n,3);
  assert.equal(purgeAskRecoveryText(db,now),0);
}));
test("private or shared agent, changed generation and account mismatch are purged; other account is unaffected",()=>fixture(db=>{
  add(db,"private",now); add(db,"other",now,"u2","c","d");
  db.exec("INSERT INTO private_bots VALUES('b')");
  assert.equal(purgeAskRecoveryText(db,now),1); assert.equal(payload(db,"other","u2"),"fixture");
  db.exec("DELETE FROM private_bots; INSERT INTO bot_shares VALUES('a')"); add(db,"shared",now);
  assert.equal(purgeAskRecoveryText(db,now),1);
  db.exec("DELETE FROM bot_shares; UPDATE bots SET generation=2 WHERE id='a'"); add(db,"stale",now);
  assert.equal(purgeAskRecoveryText(db,now),1);
  add(db,"foreign",now,"u1","b","c"); assert.equal(purgeAskRecoveryText(db,now),1);
}));
test("the same fresh and eligibility predicates deny recovery before the periodic purge",()=>fixture(db=>{
  add(db,"old",now-ASK_RECOVERY_TTL_MS); add(db,"valid",now);
  const canRestore=()=>db.prepare(`SELECT ask_id FROM agent_ask_receipts WHERE ${askRecoveryFresh} AND ${askRecoveryEligible} ORDER BY ask_id`).all(...askRecoveryWindow(now)).map(r=>r.ask_id);
  assert.deepEqual(canRestore(),["valid"]); db.exec("UPDATE bots SET hidden=1 WHERE id='b'"); assert.deepEqual(canRestore(),[]);
}));
test("cleanup is bounded and repeatable without deleting deduplication metadata",()=>fixture(db=>{
  for(let i=0;i<ASK_RECOVERY_SWEEP_LIMIT+2;i++)add(db,String(i),now-ASK_RECOVERY_TTL_MS);
  assert.equal(purgeAskRecoveryText(db,now),ASK_RECOVERY_SWEEP_LIMIT);
  assert.equal(purgeAskRecoveryText(db,now),2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM agent_ask_receipts").get()?.n,ASK_RECOVERY_SWEEP_LIMIT+2);
}));
