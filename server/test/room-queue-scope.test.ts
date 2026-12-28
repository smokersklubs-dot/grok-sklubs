import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";

process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-room-queue-"));
process.env.SESSION_SECRET="fixture-room-queue-secret-only";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.DEFAULT_MODEL="fixture:fixture-1";
const {registerProvider}=await import("../src/llm/index.js");
const {users,bots,rows}=await import("../src/store.js");
const {hashPassword}=await import("../src/auth.js");
const {q}=await import("../src/db.js");
const {inQueue,enqueue}=await import("../src/agent/loop.js");
const {createRoom,wakeInRoom}=await import("../src/agent/team.js");
const {setPrivateBot}=await import("../src/agent/privatebots.js");
import type {BotRecord} from "../src/store.js";
const asked:string[]=[];
registerProvider({id:"fixture",label:"Fixture",models:["fixture-1"],available:()=>true,
 async runTurn(req){
  asked.push(req.messages.at(-1)?.content.filter(x=>x.type==="text").map(x=>x.text).join("\n")??"");
  return {content:[{type:"text",text:"Fixture only."}],stopReason:"end",model:"fixture-1",usage:{inputTokens:1,outputTokens:1,cachedTokens:0}};
 }});
const owner=users.create("room-queue-owner@example.test","Owner",hashPassword("owner-password-1"),"en");
const other=users.create("room-queue-other@example.test","Other",hashPassword("other-password-1"),"en");
let n=0;
function fixture(){
 const bot=bots.create(owner.id,{name:"Member"+(++n),model:"fixture:fixture-1"});
 const second=bots.create(owner.id,{name:"Member"+(++n),model:"fixture:fixture-1"});
 const room=createRoom(owner.id,"Room"+(++n),[bot.id]);
 return {bot,second,room};
}
async function delayed(bot:BotRecord,fn:()=>void){
 let start!:()=>void,release!:()=>void;
 const started=new Promise<void>(r=>start=r);
 const barrier=new Promise<void>(r=>release=r);
 const held=inQueue(bot.id,async()=>{start();await barrier;});
 await started;
 try{fn();}finally{release();await held;}
 // This barrier runs behind the native queued model turn on the same lane.
 await inQueue(bot.id,async()=>{});
}
function send(room:BotRecord,bot:BotRecord,marker:string){
 rows.append(room,{kind:"message",role:"user",text:marker});
 wakeInRoom(room,owner,marker,null,0,false,0,[bot]);
}
test("a group task queued before removal is not admitted to the model afterwards",async()=>{
 const {room,bot,second}=fixture(),marker="REMOVED-MEMBER-CONTENT-DO-NOT-DELIVER";
 await delayed(bot,()=>{send(room,bot,marker);bots.patch(room.id,{memberIds:[second.id]});});
 assert.equal(asked.some(x=>x.includes(marker)),false);
});
test("a queued group task from an erased room generation is not admitted",async()=>{
 const {room,bot}=fixture(),marker="ERASED-GROUP-CONTENT-DO-NOT-DELIVER";
 await delayed(bot,()=>{send(room,bot,marker);bots.resetConversation(room.id);});
 assert.equal(asked.some(x=>x.includes(marker)),false);
});
test("a queued group task fails closed when the recipient becomes private",async()=>{
 const {room,bot}=fixture(),marker="PRIVATE-MEMBER-CONTENT-DO-NOT-DELIVER";
 await delayed(bot,()=>{send(room,bot,marker);setPrivateBot(bot,true);});
 assert.equal(asked.some(x=>x.includes(marker)),false);
});
test("legacy group prompt without a scope is not silently replayed; legitimate new wake still works",async()=>{
 const {room,bot}=fixture(),old="LEGACY-UNBOUND-GROUP-CONTENT";
 enqueue(bot.id,{kind:"system",text:'New message in the group chat "Old Room" (members: Somebody).\n'+old});
 await inQueue(bot.id,async()=>{});
 assert.equal(asked.some(x=>x.includes(old)),false);
 const marker="VALID-GROUP-CONTENT";
 send(room,bot,marker);
 await inQueue(bot.id,async()=>{});
 assert.equal(asked.filter(x=>x.includes(marker)).length,1);
});

// An internal wake without persisted room-message evidence must stay closed.
test("an unpersisted group message cannot wake a member; a persisted one does",async()=>{
 const {room,bot}=fixture(),marker="UNPERSISTED-GROUP-CONTENT";
 wakeInRoom(room,owner,marker,null,0,false,0,[bot]);
 await inQueue(bot.id,async()=>{});
 assert.equal(asked.some(x=>x.includes(marker)),false);
 send(room,bot,marker);
 await inQueue(bot.id,async()=>{});
 assert.equal(asked.filter(x=>x.includes(marker)).length,1);
});
