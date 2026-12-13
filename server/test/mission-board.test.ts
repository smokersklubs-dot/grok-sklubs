import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { missionBoards } from "../src/migrations/039-mission-boards.js";
import { createMissionBoards } from "../src/agent/mission-board.js";
const a={owner:"u",bot:"a",generation:1},b={owner:"u",bot:"b",generation:1};
function setup(){
 const db=new DatabaseSync(":memory:");db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u'),('v'); INSERT INTO bots VALUES('a'),('b'),('c');");
 missionBoards(db);let enabled=true;const boards=createMissionBoards(db,(owner,members)=>enabled&&owner==="u"&&members.every(m=>m.generation===1&&["a","b"].includes(m.bot)));
 return {db,boards,revoke:()=>{enabled=false;}};
}
test("mission members exchange updates, read cursor and idempotent retry",t=>{const f=setup();t.after(()=>f.db.close());const m=f.boards.create(a,"Research",[b]);const r=f.boards.post(b,m.id,"one","finding","Found evidence",true);assert.equal(r.replayed,false);assert.equal(f.boards.post(b,m.id,"one","finding","Found evidence",true).seq,r.seq);assert.throws(()=>f.boards.post(b,m.id,"one","finding","changed",true));assert.equal(f.boards.read(a,m.id).entries[0].text,"Found evidence");assert.equal(f.boards.read(a,m.id,r.seq).entries.length,0);});
test("foreign account, nonmember, stale generation and revoked policy denied",t=>{const f=setup();t.after(()=>f.db.close());const m=f.boards.create(a,"Research",[b]);for(const x of [{...a,owner:"v"},{...a,bot:"c"},{...a,generation:2}])assert.throws(()=>f.boards.read(x,m.id));f.revoke();assert.throws(()=>f.boards.post(b,m.id,"one","progress","update",false));assert.throws(()=>f.boards.read(a,m.id));});
test("only coordinator closes; closed board is readable but not writable",t=>{const f=setup();t.after(()=>f.db.close());const m=f.boards.create(a,"Research",[b]);assert.throws(()=>f.boards.close(b,m.id));f.boards.close(a,m.id);assert.notEqual(f.boards.read(b,m.id).closed,null);assert.throws(()=>f.boards.post(b,m.id,"one","result","done",false));});
test("durable board survives database reopen and account deletion cascades",t=>{const dir=mkdtempSync(join(tmpdir(),"ma03-"));const path=join(dir,"test.db");let db=new DatabaseSync(path);t.after(()=>{try{db.close();}catch{}rmSync(dir,{recursive:true,force:true});});db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u'); INSERT INTO bots VALUES('a'),('b');");missionBoards(db);let store=createMissionBoards(db,()=>true);const m=store.create(a,"persist",[b]);store.post(b,m.id,"one","progress","saved",false);db.close();db=new DatabaseSync(path);db.exec("PRAGMA foreign_keys=ON");store=createMissionBoards(db,()=>true);assert.equal(store.read(a,m.id).entries[0].text,"saved");db.exec("DELETE FROM users WHERE id='u'");assert.throws(()=>store.read(a,m.id));assert.equal(db.prepare("SELECT count(*) n FROM ma03_entries").get()?.n,0);});


test("owner can inspect and delete own mission even after agent revocation, never another account",t=>{const f=setup();t.after(()=>f.db.close());const m=f.boards.create(a,"Private",[b]);f.boards.post(b,m.id,"one","finding","Owner record",false);assert.equal(f.boards.ownerList("u").length,1);assert.equal(f.boards.ownerList("v").length,0);assert.throws(()=>f.boards.ownerRead("v",m.id));assert.throws(()=>f.boards.ownerDelete("v",m.id));f.revoke();const detail=f.boards.ownerRead("u",m.id);assert.equal(detail.agentAccess,false);assert.equal(detail.entries[0].text,"Owner record");assert.deepEqual(f.boards.ownerDelete("u",m.id),{deleted:true});assert.equal(f.boards.ownerList("u").length,0);assert.equal(f.db.prepare("SELECT count(*) n FROM ma03_entries").get()?.n,0);});


test("coordinator briefing omits routine chatter, paginates key reports and checks ACL",t=>{const f=setup();t.after(()=>f.db.close());const m=f.boards.create(a,"Brief",[b]);f.boards.post(b,m.id,"p","progress","routine chatter",false);for(let i=0;i<13;i++)f.boards.post(b,m.id,"r"+i,i===0?"blocker":"result","important "+i,false);const brief=f.boards.briefing(a,m.id);assert.equal(brief.entries.length,12);assert.equal(brief.entries[0].kind,"blocker");assert.equal(brief.hasMore,true);assert.ok(brief.entries.every(e=>e.kind!=="progress"));assert.equal(f.boards.briefing(a,m.id,brief.next).entries.length,1);assert.throws(()=>f.boards.briefing(b,m.id));assert.throws(()=>f.boards.briefing({...a,owner:"v"},m.id));f.revoke();assert.throws(()=>f.boards.briefing(a,m.id));});
