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

test("legacy journal migration preserves existing holds without inventing a generation",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE cm07_central_leases(jobId TEXT PRIMARY KEY,workerId TEXT NOT NULL,leaseId TEXT,expiresAt INTEGER,phase TEXT NOT NULL,updatedAt INTEGER NOT NULL); INSERT INTO cm07_central_leases VALUES('old','linux-a','lease',3000,'release-pending',1000)");
 const j=createCentralLeaseJournal(db,()=>1000);
 assert.equal(j.recoveryGeneration("old","linux-a","lease"),null);
 assert.throws(()=>j.recoveryGeneration("old","linux-b","lease"));
 j.intent("new","linux-a","a".repeat(64));j.held({id:"l",jobId:"new",workerId:"linux-a",expiresAt:3000});j.beginRelease("new","linux-a","l");
 assert.equal(j.recoveryGeneration("new","linux-a","l"),"a".repeat(64));
 const again=createCentralLeaseJournal(db,()=>1000);
 assert.equal(again.recoveryGeneration("new","linux-a","l"),"a".repeat(64));
 assert.throws(()=>again.intent("bad","linux-a","wrong"));
});
