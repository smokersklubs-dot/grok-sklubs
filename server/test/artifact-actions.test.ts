import {test} from "node:test";
import assert from "node:assert/strict";
import {scopeWorkshopTurn, workshopScope, permittedRemote, workshopRequest} from "../src/artifacts/actions.js";

const ask={text:"[Atelier] Summarize",artifact:"t",artifactVersion:3,clientKey:"1234abcd",artifactAction:"ask"};
const connect={...ask,artifactAction:"connect",artifactApp:"Demo",text:"[Atelier] @Demo List projects"};
const app={name:"Demo",id:"a",status:"connected",tools:[{name:"list"}]};
test("text-only request never reads connector metadata and grants no tool",()=>{
  const scope=workshopScope(ask,()=>{throw new Error("unnecessary access")});
  assert.deepEqual(scope,{version:3,connectorId:null});
  const turn={builtin:new Map([["write",{}]]),remote:new Map([["list",{connectorId:"a"}]]),tools:[{name:"write"},{name:"list"}],tainted:false};
  scopeWorkshopTurn(turn,scope!);
  assert.equal(turn.tainted,true);assert.equal(turn.remote.size+turn.builtin.size+turn.tools.length,0);
  assert.match(workshopRequest(scope!,ask.text),/without using tools/);
});
test("request requires a real send key, version and reviewed text",()=>{
  for(const extra of [{artifactAction:"other"},{text:"list"},{artifact:""},{artifactVersion:-1},{clientKey:"a"},
    {text:"[Atelier] "},{text:"[Atelier] x\u202eZ"},{goal:true},{origin:"voice"},{attachments:["file"]},{artifactApp:"Demo"}])
    assert.equal(workshopScope({...ask,...extra},()=>[app]),null);
});
test("a missing, ambiguous, revoked or disconnected app cannot start a turn",()=>{
  for(const inventory of [[],[app,{...app,id:"b"}],[{...app,status:"needs_auth"}],[{...app,tools:[]}],[{...app,name:"Other"}]])
    assert.equal(workshopScope(connect,()=>inventory),null);
  assert.equal(workshopScope({...connect,text:"[Atelier] @Other List"},()=>[app]),null);
});
test("scope pins a single MCP identity across approval and inventory changes",()=>{
  const scope=workshopScope(connect,()=>[app])!;
  assert.deepEqual(scope,{version:3,connectorId:"a"});
  for(const tool of [{connectorId:"a",native:{}},{connectorId:"a",command:true},{connectorId:"b"},undefined])
    assert.equal(permittedRemote(scope,tool),false);
  const turn={builtin:new Map([["send",{}]]),remote:new Map([["list",{connectorId:"a"}],["mail",{connectorId:"b"}]]),
    tools:[{name:"send"},{name:"list"},{name:"mail"}],tainted:false};
  scopeWorkshopTurn(turn,scope);
  assert.deepEqual(turn.tools,[{name:"list"}]);
  assert.equal(turn.builtin.size,0);
  turn.remote.set("list",{connectorId:"replacement"});
  scopeWorkshopTurn(turn,JSON.parse(JSON.stringify(scope)));
  assert.equal(turn.remote.size+turn.tools.length,0);
});
