import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSocialDraftStore, SocialDraftError } from "../src/social-draft-store.js";

const draft=(ownerId="owner_A")=>({
  id:"social_001",ownerId,status:"draft" as const,title:"Campagne hiver",
  text:"Voici le brouillon de publication.",platforms:["linkedin","instagram"],scheduledAt:null,altText:"",
});
const db=()=>{const database=new DatabaseSync(":memory:");database.exec("PRAGMA foreign_keys=ON;");return database;};
test("SM01: social draft create/read/list and history",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);
    assert.equal(store.create("owner_A",draft()).revision,1);
    assert.equal(store.get("owner_A","social_001")?.draft.title,"Campagne hiver");
    assert.equal(store.list("owner_A").length,1);
    assert.equal(store.revisions("owner_A","social_001").length,1);
  } finally { database.close(); }
});
test("SM01: strict owner isolation for all mutations and reads",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);store.create("owner_A",draft());
    assert.equal(store.get("owner_B","social_001"),null);
    assert.deepEqual(store.list("owner_B"),[]);
    assert.deepEqual(store.revisions("owner_B","social_001"),[]);
    assert.throws(()=>store.update("owner_B","social_001",1,draft("owner_B")),(e:unknown)=>e instanceof SocialDraftError && e.status===404);
    assert.throws(()=>store.remove("owner_B","social_001",1),(e:unknown)=>e instanceof SocialDraftError && e.status===404);
    assert.equal(store.get("owner_A","social_001")?.revision,1);
  } finally { database.close(); }
});
test("SM01: revision conflict and immutable historical versions",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);
    store.create("owner_A",draft());
    const changed={...draft(),text:"Texte corrigé."};
    assert.equal(store.update("owner_A","social_001",1,changed).revision,2);
    assert.throws(()=>store.update("owner_A","social_001",1,draft()),(e:unknown)=>e instanceof SocialDraftError && e.status===409);
    assert.equal(store.revisions("owner_A","social_001")[1]?.draft.text,draft().text);
    assert.equal(store.revisions("owner_A","social_001")[0]?.draft.text,"Texte corrigé.");
  } finally { database.close(); }
});
test("SM01: reject fake published status, unknown platforms, invalid dates and oversize",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);
    assert.throws(()=>store.create("owner_A",{...draft(),status:"published"}));
    assert.throws(()=>store.create("owner_A",{...draft(),platforms:["hacked"]}));
    assert.throws(()=>store.create("owner_A",{...draft(),scheduledAt:"tomorrow"}));
    assert.throws(()=>store.create("owner_A",{...draft(),ownerId:"owner_B"}));
    assert.throws(()=>store.create("owner_A",{...draft(),text:"a".repeat(5000)}));
    assert.equal(store.list("owner_A").length,0);
  } finally { database.close(); }
});
test("SM01: remove deletes history transactionally",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);store.create("owner_A",draft());
    assert.throws(()=>store.remove("owner_A","social_001",2),(e:unknown)=>e instanceof SocialDraftError && e.status===409);
    store.remove("owner_A","social_001",1);
    assert.equal(store.get("owner_A","social_001"),null);
    assert.equal((database.prepare("SELECT COUNT(*) AS n FROM social_draft_revisions").get() as {n:number}).n,0);
  } finally { database.close(); }
});
test("SM01: drafts survive SQLite reopen",()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"sm01-"));
  const file=path.join(dir,"drafts.sqlite");
  try{
    const first=new DatabaseSync(file);first.exec("PRAGMA foreign_keys=ON;");
    createSocialDraftStore(first).create("owner_A",draft());first.close();
    const second=new DatabaseSync(file);second.exec("PRAGMA foreign_keys=ON;");
    try{assert.equal(createSocialDraftStore(second).get("owner_A","social_001")?.revision,1);}
    finally{second.close();}
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test("SM01: input is normalized and fingerprint changes on edits",()=>{
  const database=db();
  try{
    const store=createSocialDraftStore(database);
    const first=store.create("owner_A",{...draft(),title:"  Test  ",text:"  Bonjour  ",platforms:["linkedin","linkedin"]});
    assert.equal(first.draft.title,"Test");
    assert.deepEqual(first.draft.platforms,["linkedin"]);
    const second=store.update("owner_A","social_001",1,{...first.draft,text:"Bonsoir"});
    assert.notEqual(first.fingerprint,second.fingerprint);
  } finally { database.close(); }
});
