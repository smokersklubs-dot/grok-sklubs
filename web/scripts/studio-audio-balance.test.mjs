
import assert from "node:assert/strict";
import { test } from "node:test";
import { validClips, balanceGains } from "../../server/src/studioclips.ts";
import { audioSchedule, connectClipBalance } from "../src/lib/studioAudio.ts";
const c={id:"track",name:"voice",kind:"audio",path:"audio/fixture.wav",start:0,inPoint:0,outPoint:2,volume:.7};
const s={title:"Fixture",aspect:"wide",audio:"",offset:0,muted:false,scenes:[{seconds:4,media:"",text:"",style:"capture"}],clips:[c]};
test("balance is optional and accepts the full range on audio",()=>{for(const balance of [undefined,-1,-.25,0,.4,1])assert.equal(validClips([{...c,balance}]),true);});
for(const bal of [null,NaN,Infinity,-1.001,1.001,"0","0,volume=100"])test("balance rejects invalid value "+String(bal),()=>assert.equal(validClips([{...c,balance:bal}]),false));
test("non-audio does not accept a balance",()=>assert.equal(validClips([{...c,kind:"visual",path:"uploads/fixture.png",balance:.5}]),false));
test("audio schedule carries balance and preserves mute/solo semantics",()=>{const clips=[{...c,balance:.5},{...c,id:"off",name:"silent",off:true,balance:-1},{...c,id:"second",name:"ambience",balance:-.6}];const schedule=audioSchedule({...s,clips});assert.deepEqual(schedule.map(v=>[v.path,v.balance]),[["audio/fixture.wav",.5],["audio/fixture.wav",-.6]]);assert.equal(schedule[0].volume,.7);assert.equal(audioSchedule({...s,clips},"voice").length,1);assert.equal(audioSchedule({...s,clips},"silent").length,0);});

test("linear balance has unity center, no crossfeed, and rejects invalid input",()=>{assert.deepEqual(balanceGains(),{left:1,right:1});assert.deepEqual(balanceGains(-1),{left:1,right:0});assert.deepEqual(balanceGains(.25),{left:.75,right:1});assert.deepEqual(balanceGains(1),{left:0,right:1});assert.throws(()=>balanceGains(NaN),/Invalid audio balance/);});
test("preview graph retains original channels and uses speaker conversion for mono",()=>{
 const connections=[];const create=(name)=>({name,gain:{value:1},connect(to,output=0,input=0){connections.push([name,to.name,output,input]);return to;}});
 const nodes=[];const context={createGain(){const n=create("gain"+nodes.length);nodes.push(n);return n;},createChannelSplitter(n){assert.equal(n,2);return create("split");},createChannelMerger(n){assert.equal(n,2);return create("merge");}};
 const input=create("input"),master=create("master");
 connectClipBalance(context,input,master,-.5);
 assert.equal(input.channelCount,2);assert.equal(input.channelCountMode,"explicit");assert.equal(input.channelInterpretation,"speakers");
 assert.deepEqual(nodes.map(n=>n.gain.value),[1,.5]);
 assert.deepEqual(connections,[["input","split",0,0],["split","gain0",0,0],["split","gain1",1,0],["gain0","merge",0,0],["gain1","merge",0,1],["merge","master",0,0]]);
 connections.length=0;connectClipBalance(context,input,master,0);assert.deepEqual(connections,[["input","master",0,0]]);
});
