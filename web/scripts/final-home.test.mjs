import test from "node:test";
import assert from "node:assert/strict";
import { buildHome, NEED_GROUP } from "../src/lib/home.ts";
const need=(kind,at,botId="a")=>({kind,at,botId,title:kind,detail:"",botName:botId,link:{kind:"bot",botId}});
test("owner overview separates decisions and incidents, never invents results",()=>{
 const r=buildHome({needs:[need("failure",1),need("approval",2),need("question",3)],done:[],cost:{usd:0,estimatedUsd:0,turns:0}},null);
 assert.deepEqual(r.decisions.map(n=>n.kind),["approval","question"]);
 assert.equal(r.incidents.length,1);assert.equal(r.results.length,0);assert.equal(r.team.length,0);
 assert.equal(NEED_GROUP.cap,"incident");
});
test("absence is not invented work or errors",()=>{
 const r=buildHome(null,null);
 assert.equal(r.cost,null);assert.deepEqual(r.missions,[]);assert.deepEqual(r.incidents,[]);
});
test("same bot incident is not duplicated and completed activity comes from source",()=>{
 const r=buildHome({needs:[need("incident",5)],done:[{botId:"a",botName:"A",items:[{title:"actual",detail:"",at:4,link:null}]}],cost:{usd:0,estimatedUsd:0,turns:0}},[{botId:"a",name:"A",state:"error",incidentsWaiting:1,primary:true,lastActivityAt:5,mission:null,lastResult:null}]);
 assert.equal(r.incidents.length,1);assert.equal(r.results[0].title,"actual");
});
test("Accueil quick actions and « Tout voir » open what their labels say",async()=>{
 const {readFileSync}=await import("node:fs");
 const home=readFileSync(new URL("../src/components/HomeView.tsx",import.meta.url),"utf8");
 const action=(key)=>home.match(new RegExp(`t\\("finalHome\\.${key}"\\),run:\\(\\)=>([^}]+)\\}`))?.[1];
 assert.equal(action("newMission"),"setCreatingMission(true)","a real mission, as in Missions");
 assert.match(home,/<NewMissionModal onClose=\{\(\)=>setCreatingMission\(false\)\} onCreated=\{\(m\)=>\{ setCreatingMission\(false\); openMission\(m\.id\); \}\} \/>/);
 assert.equal(action("addKnowledge"),"openSource(null)","the Connaissances destination");
 assert.equal(action("openDesignStudio"),"setView(\"design\")","the label names the Design Studio it opens");
 assert.doesNotMatch(home,/openChantiers|openBoard\(/);
 assert.match(home,/title=\{t\("finalHome\.recent"\)\} more=\{!work\.results\?\.length && knownDay && model\.results\.length \? \(\)=>setView\("today"\) : \(\)=>openCreation\(null\)\}/,"créations listed: Créations");
 assert.match(home,/POST \/kpi-history/,"the header says which write runs on opening");
});
