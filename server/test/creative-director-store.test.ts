import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDirector,recordDirectorPreference} from "../src/creative-director.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-creative-director-"));
process.env.SESSION_SECRET="synthetic-test-secret-creative-director";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
delete process.env.DB_PATH;
delete process.env.CREATIVE_DIRECTOR_ENABLED;
const {users,bots}=await import("../src/store.js");
const {q}=await import("../src/db.js");
const {directorEnabled,directorStore}=await import("../src/creative-director-store.js");
const scene={version:1,revision:1,brief:{purpose:"photography",objective:"Synthetic project",audience:"Reviewers",subject:"Fictional sphere",concept:"Quiet editorial",composition:"One hero",lighting:"Softbox left",materials:"Ceramic",palette:"Charcoal",typography:"",exactCopy:[],preserve:[],avoid:[],aspect:"1:1",quality:"premium"},references:[],locked:[]};
test("disabled by default; encrypted scoped state and revision guard",()=>{
 const a=users.create("director-a@example.test","Synthetic A","unused-test-hash");
 const b=users.create("director-b@example.test","Synthetic B","unused-test-hash");
 const bot=bots.create(a.id,{name:"Director",hidden:true}),other=bots.create(b.id,{name:"Other",hidden:true});
 const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0};
 assert.equal(directorEnabled(),false);assert.throws(()=>directorStore.create(scope,startDirector(scene,2)));
 process.env.CREATIVE_DIRECTOR_ENABLED="1";
 try{
  const created=directorStore.create(scope,startDirector(scene,2));
  assert.equal(directorStore.list(scope).length,1);
  const marker="Synthetic private preference marker";
  const updated=directorStore.update(scope,created.id,1,s=>recordDirectorPreference(s,1,marker));
  assert.equal(updated.state.revision,2);
  assert.throws(()=>directorStore.update(scope,created.id,1,s=>recordDirectorPreference(s,1,"stale")));
  const row=q.get<{state_enc:string}>("SELECT state_enc FROM creative_director_projects WHERE id=?",created.id)!;
  assert.ok(row.state_enc.startsWith("v2:"));assert.ok(!row.state_enc.includes(marker));
  assert.equal(directorStore.read(scope,created.id).state.events.length,1);
  assert.throws(()=>directorStore.read({...scope,userId:b.id},created.id));
  assert.throws(()=>directorStore.read({userId:b.id,botId:other.id,generation:other.generation,thread:0},created.id));
  assert.throws(()=>directorStore.read({...scope,thread:1},created.id));
  q.run("UPDATE bots SET generation=generation+1 WHERE id=?",bot.id);
  assert.throws(()=>directorStore.read(scope,created.id));
  assert.equal(directorStore.list({...scope,generation:bot.generation+1}).length,0);
  q.run("UPDATE bots SET generation=? WHERE id=?",bot.generation,bot.id);
  assert.throws(()=>directorStore.remove(scope,created.id,1));
  assert.equal(directorStore.remove(scope,created.id,2).deleted,true);
  assert.throws(()=>directorStore.read(scope,created.id));
 }finally{delete process.env.CREATIVE_DIRECTOR_ENABLED;}
});

test("native creative director is opt-in and refuses member or API-origin private access",async()=>{
 const {creativeDirectorTools}=await import("../src/agent/creative-director-tools.js");
 const {builtinTools}=await import("../src/agent/tools.js");
 const name="creative_director_project";
 assert.equal(creativeDirectorTools().length,0);
 assert.ok(!builtinTools().some(t=>t.spec.name===name));
 const user=users.create("director-tools@example.test","Synthetic tool owner","unused-test-hash");
 const bot=bots.create(user.id,{name:"Director tool test",hidden:true});
 process.env.CREATIVE_DIRECTOR_ENABLED="1";
 try{
  const tool=builtinTools({owner:user.id}).find(t=>t.spec.name===name);
  assert.ok(tool);assert.equal(tool.gate?.({operation:"list",payload:{}},{botId:bot.id,tainted:false})?.strict,true);
  for(const origin of ["member","api"]){
   const result=await tool.run({operation:"list",payload:{}},{bot,user,origin,depth:0,signal:new AbortController().signal});
   assert.equal(result.isError,true);
  }
  const foreign=users.create("director-foreign@example.test","Synthetic foreign","unused-test-hash");
  assert.equal((await tool.run({operation:"list",payload:{}},{bot,user:foreign,origin:"user",depth:0,signal:new AbortController().signal})).isError,true);
 }finally{delete process.env.CREATIVE_DIRECTOR_ENABLED;}
});
