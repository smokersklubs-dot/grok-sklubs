import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {canonicalVisionInput,authorizeVisionHold} from "../src/creative-compute-vision-hold.js";
import type {VisionFacts,VisionRequest} from "../src/creative-compute-policy.js";
const scope={tenantId:"alice",projectId:"project1"},now=10000;
const raw={version:1,operation:"vision-video",sourceSha256:"a".repeat(64),modelSha256:"1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112",pipeline:"video-cfr-v1",mode:"preserve-cfr"};
const inputDigest=createHash("sha256").update(canonicalVisionInput(raw)).digest("hex");
const request:VisionRequest={...scope,operation:"vision-video",inputDigest,grantId:"grant1",allowPrivateWorker:true,allowBrowser:false};
function facts():VisionFacts{return {tenantId:"alice",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"alice"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:true,gpuAllowed:true},visionGrant:{id:"grant1",...scope,inputDigest,expiresAt:now+60000},workers:[{id:"private",tier:"vps-cpu",qualifiedEngines:["vision-cpu"],healthy:true,capacityAvailable:true,privateTenantId:"alice",paid:false,production:true}]};}
test("canonical input is stable and binds model, source and mode",()=>{const r=authorizeVisionHold(scope,request,facts(),raw,now);assert.equal(r.key,"grant1");assert.equal(r.inputDigest,inputDigest);assert.equal(r.input.toString(),canonicalVisionInput({...raw}).toString());assert.deepEqual(r.units,{cpu:1,ramMiB:2048,gpu:0,vramMiB:0});});
test("no arbitrary file paths, commands, model or pipeline accepted",()=>{for(const x of [{...raw,path:"/etc/passwd"},{...raw,command:"anything"},{...raw,modelSha256:"0".repeat(64)},{...raw,pipeline:"unknown"},{...raw,mode:"sampled"}])assert.throws(()=>canonicalVisionInput(x));});
test("scope, source digest, grant and expired admission refused",()=>{assert.throws(()=>authorizeVisionHold({...scope,tenantId:"bob"},request,facts(),raw,now));assert.throws(()=>authorizeVisionHold({...scope,projectId:"other"},request,facts(),raw,now));assert.throws(()=>authorizeVisionHold(scope,request,facts(),{...raw,sourceSha256:"b".repeat(64)},now));const f=facts();f.visionGrant=null;assert.throws(()=>authorizeVisionHold(scope,request,f,raw,now));assert.throws(()=>authorizeVisionHold(scope,request,facts(),raw,now+60000));});
test("shared, unqualified and GPU-only candidate do not admit a CPU hold",()=>{for(const w of [{privateTenantId:null},{qualifiedEngines:[]},{tier:"gpu-worker" as const,qualifiedEngines:["vision-gpu" as const]}]){const f=facts();f.workers=[{...f.workers[0]!,...w}];assert.throws(()=>authorizeVisionHold(scope,request,f,raw,now));}});
