import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";

process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-room-offer-"));
process.env.SESSION_SECRET="fixture-room-offer-secret-only";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.DEFAULT_MODEL="fixture:fixture-1";
delete process.env.AUX_MODEL;
const {registerProvider}=await import("../src/llm/index.js");
const {users,bots,rows}=await import("../src/store.js");
const {hashPassword}=await import("../src/auth.js");
const {q}=await import("../src/db.js");
const team=await import("../src/agent/team.js");
const routing=await import("../src/agent/roomrouting.js");
const {setPrivateBot}=await import("../src/agent/privatebots.js");
import type {BotRecord} from "../src/store.js";
registerProvider({id:"fixture",label:"Fixture",models:["fixture-1"],available:()=>true,
 async runTurn(){return {content:[{type:"text",text:"Fixture only."}],stopReason:"end",model:"fixture-1",usage:{inputTokens:1,outputTokens:1,cachedTokens:0}};}});
const owner=users.create("room-offer-owner@example.test","Owner",hashPassword("owner-password-1"),"en");
const other=users.create("room-offer-other@example.test","Other",hashPassword("other-password-1"),"en");
let n=0;
function roomFixture(){
 const a=bots.create(owner.id,{name:"Agent"+(++n),model:"fixture:fixture-1"});
 const b=bots.create(owner.id,{name:"Agent"+(++n),model:"fixture:fixture-1"});
 const room=team.createRoom(owner.id,"Room"+(++n),[a.id]);
 routing.roomRouting.set(room.id,{askFirst:true});
 return {a,b,room};
}
function root(room:BotRecord,text="Thread fixture"){
 return rows.append(room,{kind:"message",role:"user",text}).seq;
}
async function offer(room:BotRecord,a:BotRecord,text:string,thread=0){
 rows.append(room,{kind:"message",role:"user",text},thread);
 await routing.routeAuto(room,owner,text,[a],thread);
}
function botPost(room:BotRecord,a:BotRecord,text:string,thread=0){
 const r=rows.append(room,{kind:"message",role:"assistant",text,origin:{kind:"bot",id:a.id,name:a.name}},thread);
 routing.noteBotPost(room,a,thread);return r.seq;
}
const count=(botId:string)=>q.get<{n:number}>("SELECT COUNT(*) AS n FROM bot_queue WHERE bot_id=?",botId)?.n??0;

test("offer cannot be approved by a new chat generation's yes or reused reaction number",async()=>{
 const {room,a}=roomFixture();
 await offer(room,a,"Prepare old confidential task");
 const oldOffer=botPost(room,a,"I can prepare it.");
 assert.equal(routing.pendingOffer(room.id)?.offerSeq,oldOffer);
 bots.resetConversation(room.id);
 const fresh=bots.byId(room.id)!;
 // Recycled sequence numbers and neutral yes cannot refer to an erased generation.
 rows.append(fresh,{kind:"message",role:"user",text:"yes"});
 const before=count(a.id);
 assert.equal(routing.answerOffer(fresh,owner,"yes",[a],0),false);
 routing.offerReaction(fresh,owner,oldOffer,"👍");
 assert.equal(count(a.id),before);
 assert.equal(routing.pendingOffer(room.id),null);
});

test("wrong-thread bot post never becomes an offer reaction",async()=>{
 const {room,a}=roomFixture();
 const first=root(room,"First topic"),second=root(room,"Second topic");
 await offer(room,a,"Prepare private first topic",first);
 const wrong=botPost(room,a,"Unrelated second-topic update",second);
 const before=count(a.id);
 routing.offerReaction(room,owner,wrong,"👍");
 assert.equal(count(a.id),before,"unrelated reaction must not start old work");
 const actual=botPost(room,a,"I can prepare the first topic",first);
 routing.offerReaction(room,owner,actual,"👍");
 assert.equal(count(a.id),before+1);
});

test("a yes before an actual offer post cannot authorize the planned work",async()=>{
 const {room,a}=roomFixture();
 await offer(room,a,"Prepare a quote");
 rows.append(room,{kind:"message",role:"user",text:"yes"});
 const before=count(a.id);
 assert.equal(routing.answerOffer(room,owner,"yes",[a],0),false);
 assert.equal(count(a.id),before);
 const seq=botPost(room,a,"I can prepare it");
 routing.offerReaction(room,owner,seq,"👍");
 assert.equal(count(a.id),before+1);
});

test("fresh group membership, private flag, target generation and owner fence every room wake",()=>{
 const {room,a,b}=roomFixture();
 const send=(r:BotRecord,target:BotRecord,user=owner)=>team.wakeInRoom(r,user,"Private collaboration",null,0,false,0,[target]);
 const before=count(a.id);
 bots.patch(room.id,{memberIds:[b.id]});
 send(room,a);assert.equal(count(a.id),before,"removed member must not see delayed group content");
 bots.patch(room.id,{memberIds:[a.id]});
 const current=bots.byId(room.id)!;
 setPrivateBot(a,true);
 assert.equal(routing.candidatesOf(current).some(m=>m.id===a.id),false);
 send(current,a);assert.equal(count(a.id),before,"private companion must not wake");
 setPrivateBot(a,false);
 bots.resetConversation(a.id);
 send(current,a);assert.equal(count(a.id),before,"stale companion generation must not wake");
 send(current,bots.byId(a.id)!,other);assert.equal(count(a.id),before,"foreign account context rejected");
 rows.append(current,{kind:"message",role:"user",text:"Fresh legitimate task"});
 team.wakeInRoom(current,owner,"Fresh legitimate task",null,0,false,0,[bots.byId(a.id)!,bots.byId(a.id)!]);
 assert.equal(count(a.id),before+1,"one wake for one eligible target");
});
