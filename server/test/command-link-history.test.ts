import test from "node:test";
import assert from "node:assert/strict";
import { addDirectExchange } from "../src/command-link-history.js";
import type { CommandExchange, CommandLink } from "../src/commandtypes.js";
const msg = (at: number, fromId: string, toId: string, seq: number): CommandExchange => ({at,fromId,toId,text:"fixture",botId:toId,seq,thread:0});
const link = (): CommandLink => ({id:"message:a|b",kind:"message",from:"a",to:"b",count:0,lastAt:0,roomId:null,roomName:"",exchange:[]});
test("reciprocal messages follow the latest real direction and retain a stable pair id",()=>{
  const l = link();
  addDirectExchange(l,msg(3,"b","a",1),4);
  addDirectExchange(l,msg(1,"a","b",1),4);
  addDirectExchange(l,msg(2,"a","b",2),4);
  assert.deepEqual([l.from,l.to,l.lastAt,l.id,l.count],["b","a",3,"message:a|b",3]);
  assert.deepEqual(l.exchange.map(x=>x.at),[3,2,1]);
});
test("bounded history selects the latest messages regardless of scan order",()=>{
  const l = link();
  for(let i=1;i<=5;i++)addDirectExchange(l,msg(i,"a","b",i),4);
  addDirectExchange(l,msg(9,"b","a",9),4);
  addDirectExchange(l,msg(7,"b","a",7),4);
  assert.equal(l.count,7);
  assert.deepEqual(l.exchange.map(x=>x.at),[9,7,5,4]);
  assert.deepEqual([l.from,l.to],["b","a"]);
});
test("same-time messages resolve deterministically without relying on scan order",()=>{
  const a=link(),b=link();
  const messages=[msg(5,"a","b",1),msg(5,"b","a",1),msg(5,"a","b",2)];
  for(const m of messages)addDirectExchange(a,m,4);
  for(const m of [...messages].reverse())addDirectExchange(b,m,4);
  assert.deepEqual(a,b);
});
