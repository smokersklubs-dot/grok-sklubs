import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChatItems } from "../src/lib/chatItems.ts";
import { isQuietChatReceipt } from "../../server/src/clientshared/chatPresentation.ts";

const day = new Date(2026, 10, 16, 10).getTime();
const row = (seq, body, at = day+seq, thread=0) => ({botId:"b",generation:1,seq,rev:1,createdAt:at,body,thread});
const msg = (seq,text,role="assistant",at=day+seq) => row(seq,{kind:"message",role,text},at);
const quiet = (seq,at=day+seq) => row(seq,{kind:"event",event:"progress",quiet:true,text:"Technical receipt"},at);
const step = (seq,status="done") => row(seq,{kind:"step",callId:"c"+seq,tool:"tool",label:"A step",status,args:{}});
const items = (rows,running=false,thread=0) => buildChatItems(rows,running,at=>String(at),thread);

test("quiet background timestamps do not create orphan dividers or separate consecutive messages",()=>{
  const a=msg(1,"One"),b=msg(3,"Two"),q=quiet(2),overnight=quiet(4,day+2*3600000);
  const input=[a,q,b,overnight];
  const out=items(input);
  assert.deepEqual(out.map(i=>i.key),["d1","m1"]);
  assert.deepEqual(out[1].rows,[a,b]);
  assert.equal(input.length,4,"stored/history rows are not mutated");
  assert.equal(input[3],overnight);
  assert.deepEqual(items([overnight]),[]);
});

test("quiet technical events no longer separate the current tool group, and warnings remain visible",()=>{
  const input=[msg(5,"Please","user"),step(6),quiet(7),step(8),quiet(9)];
  const out=items(input,true);
  assert.deepEqual(out.map(i=>i.key),["d5","m5","s6"]);
  assert.deepEqual(out.at(-1).rows.map(r=>r.seq),[6,8]);
  const warning=row(10,{kind:"event",event:"progress",quiet:true,tone:"warn",text:"Action needed"});
  assert.equal(items([...input,warning],true).at(-1).row,warning);
  const meaningful=row(11,{kind:"event",event:"progress",text:"The export is ready"});
  assert.equal(items([...input,meaningful],true).at(-1).row,meaningful);
});

test("approval cards, actual errors, calls, undo actions, attachments and results are never hidden",()=>{
  for (const body of [
    {kind:"notice",tone:"error",text:"Blocked"},
    {kind:"card",card:{type:"approval",title:"Confirm"}},
    {kind:"event",event:"call",quiet:true,text:"Call ended"},
    {kind:"event",event:"selfupdate",quiet:true,text:"Changed",undo:{revisionId:"r",status:"available"}},
    {kind:"event",event:"relay",quiet:true,text:"Command",cmd:{ref:"x",running:true}},
    {kind:"event",event:"progress",text:"Outcome"},
    {kind:"message",role:"assistant",text:"",attachments:[{path:"file",name:"file",mime:"text/plain",size:1}]},
  ]) {
    assert.equal(isQuietChatReceipt(body),false);
    assert.equal(items([row(20,body)]).at(-1).t === "row" || items([row(20,body)]).at(-1).t === "msgs",true);
  }
  assert.equal(isQuietChatReceipt({kind:"event",event:"routine",quiet:true,text:"Nothing new"}),true);
  assert.equal(isQuietChatReceipt({kind:"event",event:"progress",quiet:true,tone:"warn",text:"Blocked"}),false);
});
