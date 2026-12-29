import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveBeforeAction } from '../src/components/social/draftAction.ts';
import { zonedTimeToIso, isoToZonedTime, planningZones } from '../src/components/social/planningTime.ts';
import { connectionState } from '../src/components/social/connectionCard.ts';

test('draft saved before a failed approval request is immediately adopted; retry cannot create a duplicate',async()=>{
 let current=null, dirty=true, creates=0, updates=0, asks=[];
 const persist = async existing => { if(existing){updates++;return {...existing,revision:existing.revision+1};}creates++;return {id:'draft-one',revision:1}; };
 const commit = p => { current=p;dirty=false; };
 await assert.rejects(saveBeforeAction(current,dirty,persist,commit,async p=>{asks.push(p.id);throw Error('approval unavailable');}));
 assert.deepEqual(current,{id:'draft-one',revision:1}); assert.equal(dirty,false);
 await saveBeforeAction(current,dirty,persist,commit,async p=>{asks.push(p.id);return p});
 assert.equal(creates,1);assert.equal(updates,0);assert.deepEqual(asks,['draft-one','draft-one']);
 // An edited draft saved at a new revision before an agent request also keeps that revision on failure.
 dirty=true;
 await assert.rejects(saveBeforeAction(current,dirty,persist,commit,async()=>{throw Error('agent unavailable')}));
 assert.equal(current.revision,2);assert.equal(updates,1);
});
test('failed persistence never invokes or commits the follow-up action',async()=>{
 let commits=0,actions=0;
 await assert.rejects(saveBeforeAction(null,true,async()=>{throw Error('save failed')},()=>{commits++},async()=>{actions++}));
 assert.equal(commits,0);assert.equal(actions,0);
});
test('explicit Paris, UTC, Shanghai and Toronto time zones map exact intended instants',()=>{
 assert.deepEqual(zonedTimeToIso('2027-01-15T10:00','Europe/Paris'),{kind:'ok',iso:'2027-01-15T09:00:00.000Z'});
 assert.deepEqual(zonedTimeToIso('2027-01-15T10:00','Asia/Shanghai'),{kind:'ok',iso:'2027-01-15T02:00:00.000Z'});
 assert.deepEqual(zonedTimeToIso('2027-01-15T10:00','America/Toronto'),{kind:'ok',iso:'2027-01-15T15:00:00.000Z'});
 assert.deepEqual(zonedTimeToIso('2027-07-15T10:00','UTC'),{kind:'ok',iso:'2027-07-15T10:00:00.000Z'});
 assert.deepEqual(zonedTimeToIso('2027-07-15T10:00','Europe/Paris'),{kind:'ok',iso:'2027-07-15T08:00:00.000Z'});
 assert.equal(isoToZonedTime('2027-07-15T08:00:00.000Z','Europe/Paris'),'2027-07-15T10:00');
 assert.equal(isoToZonedTime('2027-07-15T08:00:00.000Z','Asia/Shanghai'),'2027-07-15T16:00');
});
test('DST skipped and ambiguous local times are rejected rather than silently moved; invalid inputs cannot schedule',()=>{
 assert.deepEqual(zonedTimeToIso('2027-03-28T02:30','Europe/Paris'),{kind:'invalid'});
 assert.deepEqual(zonedTimeToIso('2027-10-31T02:30','Europe/Paris'),{kind:'ambiguous'});
 assert.deepEqual(zonedTimeToIso('2027-03-14T02:30','America/Toronto'),{kind:'invalid'});
 assert.deepEqual(zonedTimeToIso('2027-11-07T01:30','America/Toronto'),{kind:'ambiguous'});
 for(const v of ['2027-02-29T10:00','2027-13-01T10:00','not a date']) assert.deepEqual(zonedTimeToIso(v,'UTC'),{kind:'invalid'});
 assert.deepEqual(zonedTimeToIso('2027-05-01T10:00','not/a/zone'),{kind:'invalid'});assert.deepEqual(zonedTimeToIso('','UTC'),{kind:'ok',iso:null});
 assert.ok(planningZones('America/Toronto').includes('Europe/Paris')); assert.ok(planningZones('America/Toronto').includes('America/Toronto'));
});
test('local mode and unconfigured apps never promise connection, mixed accounts show reconnect',()=>{
 const n={id:'x',appConfigured:true,auth:'oauth2'}, active={id:'active',network:'x',status:'connected'}, expired={id:'expired',network:'x',status:'needs_reauth'};
 assert.equal(connectionState(n,{accounts:[active],remoteEnabled:false}),'local');
 assert.equal(connectionState({...n,appConfigured:false},{accounts:[active],remoteEnabled:true}),'unavailable');
 assert.equal(connectionState(n,{accounts:[],remoteEnabled:true}),'ready');
 assert.equal(connectionState(n,{accounts:[active],remoteEnabled:true}),'connected');
 assert.equal(connectionState(n,{accounts:[active,expired],remoteEnabled:true}),'reauth');
});

test('provider acknowledgement is not proof of publication',async()=>{
 const {confirmedPublication,deliveryDisplay,postDisplay}=await import('../src/components/social/deliveryState.ts');
 const d=(remoteStatus)=>({status:'published',remoteStatus});
 for (const status of [null,'processing','scheduled','unknown','deleted','failed']) assert.equal(confirmedPublication(d(status)),false);
 assert.equal(confirmedPublication(d('published')),true);assert.equal(deliveryDisplay(d('processing')),'remote_pending');assert.equal(deliveryDisplay(d(null)),'remote_unknown');assert.equal(postDisplay({status:'published',deliveries:[d('published'),d('scheduled')]}),'partial');assert.equal(postDisplay({status:'published',deliveries:[d('scheduled')]}),'remote_pending');
 const {bestSlots}=await import('../src/components/social/bestSlots.ts');
 const dates=Array.from({length:5},(_,i)=>({id:String(i),scheduledAt:null,deliveries:[{...d('processing'),publishedAt:Date.now()-i*86400000,metrics:{likes:100}}]}));
 assert.equal(bestSlots(dates).measured,0);
});
