import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";
test("persistent unresolved intent, held and release states survive reopen",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-lease-")),file=join(dir,"queue.db");t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(file),j=createCentralLeaseJournal(db,()=>1000);
 j.intent("a","w");j.intent("b","w");j.held({id:"l",jobId:"b",workerId:"w",expiresAt:2000});j.launchIntent("b","w","l");j.stopped("b","w","l");j.beginRelease("b","w","l");db.close();
 const db2=new DatabaseSync(file);try{const k=createCentralLeaseJournal(db2,()=>99999);assert.deepEqual(k.unresolved().map(x=>x.phase),["intent","release-pending"]);k.released("b","w","l");assert.equal(k.unresolved().length,1);}finally{db2.close();}
});
test("cannot release launched process before confirmed stop or change identity",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());const j=createCentralLeaseJournal(db,()=>1000);
 j.intent("a","w");assert.throws(()=>j.intent("a","w"));assert.throws(()=>j.held({id:"l",jobId:"a",workerId:"other",expiresAt:2000}));j.held({id:"l",jobId:"a",workerId:"w",expiresAt:2000});
 j.launchIntent("a","w","l");assert.throws(()=>j.beginRelease("a","w","l"));assert.throws(()=>j.stopped("a","w","other"));j.renewed({id:"l",jobId:"a",workerId:"w",expiresAt:3000});j.stopped("a","w","l");j.beginRelease("a","w","l");j.released("a","w","l");assert.equal(j.unresolved().length,0);
});
