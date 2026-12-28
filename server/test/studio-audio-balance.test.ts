import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.js";
import { applyOps, describeStory } from "../src/studioops.js";
import { validClips } from "../src/studioclips.js";
import type { StudioStory } from "../src/videostudio.js";

test("the bot can change and reread one balance with the other tracks unchanged",()=>{
  const base={title:"Fixture",aspect:"wide",audio:"",offset:0,muted:false,scenes:[{seconds:4,media:"",text:"",style:"capture"}],clips:[
    {id:"track",name:"voice",kind:"audio",path:"audio/fixture.wav",start:0,inPoint:0,outPoint:2,volume:.7},
    {id:"other",name:"ambience",kind:"audio",path:"audio/other.wav",start:1,inPoint:0,outPoint:2,volume:.5,balance:-.25},
  ]} as StudioStory;
  const r=applyOps(base,[{op:"update",id:"track",set:{balance:.5}}],()=>"unused");
  assert.equal(base.clips![0].balance,undefined);assert.equal(r.story.clips![0].balance,.5);
  assert.deepEqual(r.story.clips![1],base.clips![1]);assert.equal(validClips(r.story.clips),true);
  assert.equal((describeStory(r.story,2).clips[0] as {balance?:number}).balance,.5);
  const reset=applyOps(r.story,[{op:"update",id:"track",set:{balance:null}}],()=>"unused");
  assert.equal(reset.story.clips![0].balance,undefined);
});

const missing=spawnSync("ffmpeg",["-version"]).status!==0?"ffmpeg missing":
  spawnSync("ffprobe",["-version"]).status!==0?"ffprobe missing":
  spawnSync("python3",["-c","import os; assert hasattr(os,'memfd_create')"]).status!==0?"Python/Linux memfd support missing":false;
test("real FFmpeg mix and MP4: stereo balance, precise tempo cuts, pitch and adjacent tracks",{
  skip:process.platform!=="linux"?"Linux isolated renderer fixture":mustRun("tools",missing),
},()=>{
  const fixture=fileURLToPath(new URL("./studio-audio-balance.py",import.meta.url));
  const renderer=fileURLToPath(new URL("../templates/moneyprinter/render.py",import.meta.url));
  const result=spawnSync("python3",[fixture,renderer],{encoding:"utf8",timeout:30000});
  assert.equal(result.status,0,result.stderr||String(result.error??""));
  assert.match(result.stdout,/FFmpeg: center exact; full L\/R isolation; half attenuation; 2 independent tones; delay and duration verified/);
  assert.match(result.stdout,/FFmpeg: short tempo survives, exact sample cut, slow flush, pitch choice and adjacent clip verified/);
  assert.match(result.stdout,/FFmpeg: immutable VideoProject MP4 contains retimed audio/);
});
