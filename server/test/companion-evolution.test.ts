import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(),"evolution-"));
Object.assign(process.env,{DEFAULT_MODEL:"demo",SESSION_SECRET:"companion-tests-private-fictitious",DB_PATH:":memory:",NO_SCHEDULER:"1",COMPUTER:"browser",OPEN_SIGNUP:"1",EMAIL_VERIFICATION:"0"});
for (const key of ["HOSTED_MODE","DATA_KEYS","DATA_KEY","ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE"]) delete process.env[key];
const {api} = await import("../src/routes.js");
const {bots,users,skills,memories,approvals} = await import("../src/store.js");
const {q} = await import("../src/db.js");
const {coaching,cues,coachingLine,emphasis} = await import("../src/agent/coaching.js");
const {DIMENSIONS} = await import("../src/clientshared/evolution.js");
const {recordLesson,weekReview,answerProposal} = await import("../src/agent/worklessons.js");
const {buildSystemPrompt} = await import("../src/agent/prompt.js");
const {rules} = await import("../src/rules.js");
const {memoryKeep} = await import("../src/agent/memorykeep.js");
const {decisionVersion}=await import("../src/agent/decision-context.js");
const {goals,createGoal,goalAction} = await import("../src/agent/goals.js");
const {setCriteria,recordEvidence,startReview} = await import("../src/agent/goalcriteria.js");

const jars: Record<string,string> = {};
async function call(actor:string, url:string, method="GET", body?:unknown) {
  const res=await api.request(method === "GET" ? url + "?view=profile" : url,{method,headers:{"content-type":"application/json",cookie:jars[actor]??""},body:body===undefined?undefined:JSON.stringify(body)});
  const cookie=res.headers.get("set-cookie");
  if(cookie) jars[actor]=cookie.split(";")[0];
  return {status:res.status,json:await res.json() as any,cache:res.headers.get("cache-control")};
}
for(const who of ["alpha","beta"]) {
  const r=await call(who,"/auth/signup","POST",{email:who+"@example.com",name:who,password:"test-Password123",locale:"fr"});
  assert.ok(r.status<300);
}
const user=users.byEmail("alpha@example.com")!;
const agent=()=>bots.create(user.id,{name:"Juno",model:"demo"});
const view=(id:string)=>"/bots/"+id+"/evolution";
test("owner profile, 12 actionable priorities, stale writes, no transferred rights or data",async()=>{
  const a=agent(), b=agent();
  const url=view(a.id);
  const first=await call("alpha",url);
  assert.equal(first.status,200);
  assert.equal(first.json.lessons,undefined,"opening the profile never requests the private journal");
  assert.equal(first.json.revisions,undefined);
  assert.match(first.cache!,/no-store/);
  assert.deepEqual(Object.keys(first.json.counts).sort(),[...DIMENSIONS].sort());
  assert.equal(DIMENSIONS.length,12);
  assert.equal((await call("beta",url)).status,404);
  assert.equal((await call("beta",url,"PATCH",{revision:0,version:2,focus:"initiative"})).status,404);
  assert.equal((await call("alpha",url,"PATCH",{revision:0,version:2,focus:"initiative",autonomy:"auto"})).status,400);
  assert.equal((await call("alpha",url,"PATCH",{revision:0,version:2,focus:"arbitrary instructions"})).status,400);
  let revision=0;
  for (const focus of DIMENSIONS) {
    const saved=await call("alpha",url,"PATCH",{revision,focus,version:2});
    assert.equal(saved.status,200);
    assert.equal(saved.json.profile.revision,++revision);
    const system=buildSystemPrompt(a,user,{connectorNames:[],browser:false,shell:false});
    assert.ok(system.includes(emphasis[focus]),focus);
    assert.ok(!coachingLine(coaching(b.id)).includes(emphasis[focus]));
  }
  assert.equal((await call("alpha",url,"PATCH",{revision:0,focus:null,version:1})).status,409);
  assert.equal((await call("alpha",url,"PATCH",{revision,focus:null,version:1})).json.profile.version,1);
  assert.equal(bots.byId(a.id)?.autonomy,a.autonomy);
  const note=memories.add(a.id,"PRIVATE_DETAIL");
  q.run("UPDATE memories SET confidence='confirmed' WHERE id=?",note.id);
  const old=memories.add(a.id,"EXPIRED");
  q.run("UPDATE memories SET until_day='2001-01-01' WHERE id=?",old.id);
  skills.create(a.id,"Proofreading","Brief","PRIVATE_BODY");
  skills.create(b.id,"DRAFT","Brief","PRIVATE",true,{draft:true});
  approvals.create(a.id,user.id,0,1,"sms_send");
  const x=(await call("alpha",url)).json;
  assert.equal(x.counts.memory,1);
  assert.equal(x.confirmed,1);
  assert.deepEqual(x.learned,["Proofreading"]);
  assert.deepEqual(x.approvals,["sms_send"]);
  assert.doesNotMatch(JSON.stringify(x),/PRIVATE|EXPIRED|DRAFT/);
  assert.equal((await call("alpha",view(b.id))).json.counts.memory,0);
});
test("held-out cases compare V1/V2 routing and rollback under identical inputs; no change in permissions",()=>{
  const baseline={revision:0,focus:null,version:1 as const};
  const candidate={...baseline,version:2 as const};
  const fixtures=[
    [[0,0,0,0],[]], [[0,0,1,1],["responsibility","discernment"]], [[2,0,0,0],["experience"]],
    [[0,4,0,0],["intuition"]], [[1,1,0,0],[]], [[2,2,1,1],["responsibility","discernment","experience"]],
    [[0,3,1,0],["discernment","intuition"]], [[0,0,0,1],["responsibility"]],
  ] as const;
  const check=(v:typeof baseline | typeof candidate)=>fixtures.map(([[failures,successes,caveats,unresolved],expected])=>
    JSON.stringify(cues(v,{failures,successes,caveats,unresolved}))===JSON.stringify(expected));
  const before=check(baseline),after=check(candidate);
  assert.ok(after.every(Boolean));
  assert.ok(before.every((was,i)=>!was||after[i]));
  assert.ok(before.some((was,i)=>!was&&after[i]));
  assert.deepEqual(check(baseline),before);
  for(const p of [baseline,candidate]) assert.match(coachingLine(p),/never expand permissions/);
});
test("one reviewed goal stays one result across waiting and completion",async()=>{
  const a=agent(), goal=createGoal(a,{thread:0,origin:"user",objective:"Réviser la fiche"});
  setCriteria(goal.id,["Lieu","Quantité","Référence"]);
  assert.ok(!recordEvidence(goal.id,["Paris","800 unités","V2"]));
  startReview(goal.id,"Vérifié","Rapport",decisionVersion(goal));
  const waiting=goals.set(goal,{status:"blocked"});
  assert.equal((await call("alpha",view(a.id))).json.current.total,0);
  goalAction(a,waiting.id,"accept");
  const profile=(await call("alpha",view(a.id))).json;
  assert.equal(profile.current.reviewed,1);
  assert.equal(profile.current.total,1);
  assert.equal(profile.counts.judgment,1);
});
test("validated rule: comparable domain only, no silent sharing, evidence, withdrawal and stale protection",async()=>{
  const a=agent(), sibling=agent(), now=Date.now()-4000;
  function lesson(id:string,dt:number,ok=false,objective="Prépare un devis pour ces produits") {
    recordLesson({id,botId:a.id,userId:user.id,status:ok?"complete":"blocked",objective,summary:"",reason:ok?"":"Grille locale manquante",evidence:""},now+dt);
  }
  lesson("pre-1",-1000);lesson("pre-2",-500);
  const p=weekReview(user.id,now).proposals.find(p=>p.botId===a.id)!;
  assert.ok(p);
  assert.deepEqual(rules.forBot(user.id,a.id),[]);
  const rule=answerProposal(user.id,p.key,true,now).rule!;
  lesson("after-1",500,true);lesson("other",900,true,"Monte la vidéo MP4");
  const data=(await call("alpha",view(a.id))).json;
  const m=data.methods[0];
  assert.equal(m.before.total,2);assert.equal(m.after.total,1);assert.equal(m.after.completed,1);
  assert.equal(m.after.reviewed,0,"a self-report is not a review");
  assert.equal(weekReview(user.id).methods.find(x=>x.id===rule.id)?.before.blocked,2);
  assert.equal((await call("alpha",view(sibling.id))).json.methods.length,0);
  const url=view(a.id)+"/methods/"+rule.id+"/withdraw";
  assert.equal((await call("beta",url,"POST",{revision:m.revision})).status,404);
  assert.equal((await call("alpha",url,"POST",{revision:"old"})).status,409);
  assert.equal((await call("alpha",url,"POST",{revision:m.revision})).status,200);
  assert.equal((await call("alpha",url,"POST",{revision:m.revision})).status,409);
  assert.equal(rules.forBot(user.id,a.id).length,0);
  rules.update(rule.id,{enabled:true});
  memoryKeep.bury(a.id,"Grille locale manquante");
  assert.equal(rules.forBot(user.id,a.id).length,0);
  assert.doesNotMatch(JSON.stringify((await call("alpha",view(a.id))).json),/Grille locale/);
});

test("rejected lessons and forgotten proofs leave the profile and method samples",async()=>{
  const a=agent();
  for(const id of ["retain","reject","forget"]) {
    recordLesson({id,botId:a.id,userId:user.id,status:"complete",objective:"Réviser la fiche",summary:"",reason:"",evidence:""});
  }
  q.run("UPDATE work_lessons SET status='rejected' WHERE goal_id='reject' AND bot_id=?",a.id);
  q.run("UPDATE work_lessons SET proof='Facture confidentielle Anémone' WHERE goal_id='forget' AND bot_id=?",a.id);
  const read=async()=> (await call("alpha",view(a.id))).json;
  assert.equal((await read()).counts.experience,2);
  memoryKeep.bury(a.id,"Facture confidentielle Anémone");
  const profile=await read();
  assert.equal(profile.current.total,1);
  assert.equal(profile.counts.experience,1);
  assert.doesNotMatch(JSON.stringify(profile),/Anémone/);
});
