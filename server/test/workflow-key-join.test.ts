import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { WorkflowDraft } from '../src/workflow-draft.js';
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),'ollobu-join-'));
process.env.SESSION_SECRET='test-secret-test-secret-test-secret';
const {evaluateWorkflowData:ev}=await import('../src/workflow-data.js');
const {runWorkflow,checkRunnable}=await import('../src/workflow-runner.js');
const {users}=await import('../src/store.js');
const {hashPassword}=await import('../src/auth.js');
const owner=users.create('join-owner@example.test','Owner',hashPassword('owner-password-1'),'fr');
const op={kind:'join',sources:[{nodeId:'a',path:'/id',as:'left'},{nodeId:'b',path:'/ref',as:'right'},{nodeId:'c',path:'/key',as:'third'}]};
const sample={a:[{id:'P1',name:'A'},{id:'P2',name:'B'}],b:[{ref:'P2',name:'beta'},{ref:'P1',name:'alpha'}],c:[{key:'P2',total:22},{key:'P1',total:11}]};
const wanted=[{key:'P1',left:sample.a[0],right:sample.b[1],third:sample.c[1]},{key:'P2',left:sample.a[1],right:sample.b[0],third:sample.c[0]}];
const json=(v:unknown)=>JSON.parse(JSON.stringify(v));
test('join by stable key across 3 shuffled lists, preserving field collisions in own namespace without mutation',()=>{
 const before=JSON.stringify(sample);assert.deepEqual(json(ev(sample,op)),wanted);assert.equal(JSON.stringify(sample),before);
});
test('join fails with explicit missing, duplicate, aliases, wrong types and unmatched ids; inner excludes only unmatched',()=>{
 assert.throws(()=>ev({...sample,b:[{name:'missing'}]},op),/clé.*absente/i);
 assert.throws(()=>ev({...sample,b:[{ref:'P1'},{ref:'P1'}]},op),/doublon/i);
 assert.throws(()=>ev({...sample,b:[{ref:1.5}]},op),/type/i);
 assert.throws(()=>ev({...sample,b:[{ref:'P1'}]},op),/non appari/i);
 assert.throws(()=>ev({a:sample.a,b:sample.b},op),/entrée/i);
 assert.throws(()=>ev(sample,{...op,sources:[op.sources[0],{...op.sources[1],as:'left'},op.sources[2]]}),/alias/i);
 assert.throws(()=>ev(sample,{...op,sources:[{...op.sources[0],as:'key'},op.sources[1],op.sources[2]]}),/alias/i);
 assert.throws(()=>ev(sample,{...op,sources:[{...op.sources[0],path:'/__proto__'},op.sources[1],op.sources[2]]}));
 assert.deepEqual(json(ev({...sample,b:[sample.b[1]]},{...op,mode:'inner'})),[wanted[0]]);
 assert.deepEqual(json(ev({a:[{id:1}],b:[{ref:'1'}],c:[{key:1}]},{...op,mode:'inner'})),[],'number and text identities never coerced');
});
function graph():WorkflowDraft{
 const nodes:WorkflowDraft['nodes']=[{id:'t',kind:'trigger',label:'Départ',config:{input:sample}},...['c','a','b'].map(id=>({id,kind:'action' as const,label:'Source '+id,config:{operation:{kind:'select',path:'/'+id}}})),{id:'j',kind:'action',label:'Join',config:{operation:op}},{id:'r',kind:'report',label:'Result'}];
 const pairs=[['t','c'],['t','a'],['t','b'],['b','j'],['c','j'],['a','j'],['j','r']];
 return {id:'join-graph',ownerId:owner.id,version:1,status:'draft',nodes,edges:pairs.map(([source,target],i)=>({id:'e'+i,source:source!,target:target!}))};
}
test('real workflow runner join independent of edge/node order and label rename, preview test scope, invalid graph preflight',async()=>{
 const draft=graph(); const run=await runWorkflow(draft,owner.id,{source:'manual',revision:1});assert.equal(run.status,'ok',run.error);assert.deepEqual(JSON.parse(run.result!),wanted);
 const changed={...draft,nodes:draft.nodes.map(n=>({...n,label:'Renamed '+n.id})).reverse(),edges:[...draft.edges].reverse()};
 const tested=await runWorkflow(changed,owner.id,{source:'test',revision:2});assert.equal(tested.status,'ok',tested.error);assert.deepEqual(JSON.parse(tested.result!),wanted);
 assert.throws(()=>checkRunnable({...draft,edges:draft.edges.filter(e=>!(e.source==='c'&&e.target==='j'))}),/entrée/i);
});

test('authenticated data preview exact result and missing source error; structural preview and deterministic routine use same joins',async()=>{
 const {api}=await import('../src/routes.js');const {createSession}=await import('../src/auth.js');
 const call=(value:unknown)=>api.request('/workflow-ops/preview',{method:'POST',headers:{'content-type':'application/json',cookie:'sklubot_session='+createSession(owner.id).token,'x-forwarded-for':'198.51.100.18'},body:JSON.stringify({sample:value,operation:op})});
 const ok=await call(sample);assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{ok:true,value:wanted});
 const bad=await call({a:sample.a,b:sample.b});assert.equal(bad.status,200);assert.match((await bad.json() as {error:string}).error,/entrée/i);
 const {planWorkflowDraft}=await import('../src/workflow-preview.js');const {evaluateRoutineGraph}=await import('../src/workflow-routine-data.js');
 const draft=graph();assert.equal(planWorkflowDraft(draft,owner.id).executable,false);assert.deepEqual(json(evaluateRoutineGraph(draft,owner.id).result),wanted);
});
test('an inactive source never yields a false inner match: missing branch fails and downstream report skipped',async()=>{
 const draft=graph();draft.nodes.push({id:'cond',kind:'condition',label:'Condition',config:{test:{path:'/unavailable',op:'exists'},branches:{yes:'c',no:'no'}}},{id:'no',kind:'report',label:'No'});
 draft.edges=draft.edges.filter(e=>!(e.source==='t'&&e.target==='c'));draft.edges.push({id:'extra1',source:'t',target:'cond'},{id:'extra2',source:'cond',target:'c'},{id:'extra3',source:'cond',target:'no'});
 const run=await runWorkflow(draft,owner.id,{source:'manual',revision:1});assert.equal(run.status,'error');assert.match(run.error,/entrée/i);assert.equal(run.steps.find(s=>s.nodeId==='r')?.status,'skipped');
});
