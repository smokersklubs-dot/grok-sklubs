import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {inflateRawSync} from "node:zlib";
import {createCreativeQueue,type WorkerOffer} from "../src/creative-compute-queue.js";
import {prepareComputeBundle} from "../src/creative-compute-bundle.js";
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const scope={tenantId:"alice",projectId:"one"},capacity={cpu:1,ramMiB:256,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"synthetic",engines:["godot-linux"],capacity,privateTenant:null,production:true,paid:false};
const inputDigest="a".repeat(64);
function fixture(){
 const db=new DatabaseSync(":memory:");const queue=createCreativeQueue(db,{globalJobs:2,tenantJobs:2,tenantActive:1,maxRecords:10,capacity},()=>true);
 const job=queue.enqueue(scope,{key:"one",operation:"godot-export",engine:"godot-linux",inputDigest,priority:0,units:capacity});
 const files=[{path:"game/project.godot",bytes:Buffer.from('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n')},{path:"game/main.tscn",bytes:Buffer.from('[gd_scene format=3]\n[node name="Demo" type="Node3D"]\n')},{path:"game/main.gd",bytes:Buffer.from("extends Node3D\n")}];
 const manifest=Buffer.from(JSON.stringify({version:1,operation:"godot-export",inputSha256:inputDigest,artifacts:files.map(f=>({path:f.path,bytes:f.bytes.length,sha256:hash(f.bytes)}))}));
 const claim=queue.claim(worker)!;queue.start(job.id,worker,claim.token);queue.finish(job.id,worker.id,claim.token,"succeeded",hash(manifest),true);
 return {db,job:queue.read(scope,job.id),stage:{manifest,files}};
}
function unpack(zip:Buffer){
 const result=new Map<string,Buffer>();let pos=0;
 while(zip.readUInt32LE(pos)===0x04034b50){const method=zip.readUInt16LE(pos+8),packed=zip.readUInt32LE(pos+18),length=zip.readUInt16LE(pos+26),extra=zip.readUInt16LE(pos+28),name=zip.subarray(pos+30,pos+30+length).toString();const start=pos+30+length+extra,body=zip.subarray(start,start+packed);result.set(name,method===8?inflateRawSync(body):body);pos=start+packed;}
 return result;
}
test("verified Godot source archive preserves files and is deterministic",async t=>{const f=fixture();t.after(()=>f.db.close());const a=await prepareComputeBundle(f.job,f.stage),b=await prepareComputeBundle(f.job,f.stage);assert.equal(a.sha256,b.sha256);const files=unpack(a.zip);for(const x of f.stage.files)assert.ok(files.get(x.path)?.equals(x.bytes));assert.ok(files.get("manifest.json")?.equals(f.stage.manifest));assert.equal(a.report.downloadOnly,true);assert.equal(a.report.productionQualified,false);});
test("reject path traversal, duplicate, extra and tampered files",async t=>{const f=fixture();t.after(()=>f.db.close());for(const files of [[{...f.stage.files[0],path:"../main.gd"},...f.stage.files.slice(1)],[f.stage.files[0],f.stage.files[0],f.stage.files[2]],[...f.stage.files,f.stage.files[0]],[{...f.stage.files[0],bytes:Buffer.from("tampered")},...f.stage.files.slice(1)]])await assert.rejects(prepareComputeBundle(f.job,{...f.stage,files}));});
test("refuse incomplete state, wrong operation and manifest identity",async t=>{const f=fixture();t.after(()=>f.db.close());await assert.rejects(prepareComputeBundle({...f.job,state:"running"},f.stage));await assert.rejects(prepareComputeBundle({...f.job,operation:"nedo-cloth"},f.stage));await assert.rejects(prepareComputeBundle(f.job,{...f.stage,manifest:Buffer.from("{}")}));});
