import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync,mkdirSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {inflateRawSync} from "node:zlib";
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"ollobu-app-delivery-"));
process.env.SESSION_SECRET="fixture-source-delivery-only";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
const {api}=await import("../src/routes.js");
const {users,bots}=await import("../src/store.js");
const {createSession,SESSION_COOKIE}=await import("../src/auth.js");
const {config}=await import("../src/config.js");
const {saveText}=await import("../src/botfileops.js");
const owner=users.create("delivery-owner@example.test","Owner","fixture","fr");
const stranger=users.create("delivery-stranger@example.test","Stranger","fixture","fr");
const bot=bots.create(owner.id,{name:"Developer"});
const cookies=[owner,stranger].map(u=>`${SESSION_COOKIE}=${createSession(u.id).token}`);
const root=path.join(config.workspaceDir,bot.id);mkdirSync(path.join(root,"demo"),{recursive:true});
const sha=(x:string|Buffer)=>createHash("sha256").update(x).digest("hex");
const file=(p:string,s:string)=>({kind:"library",path:p,name:p.split("/").at(-1),bytes:Buffer.byteLength(s),digest:sha(s)});
const call=(method:string,url:string,data?:unknown,account=0)=>api.request(url,{method,headers:{cookie:cookies[account]!,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});
let n=0;
async function make(files:unknown[],kind="app"){
 const cr=await call("POST","/creations",{botId:bot.id,title:"Fixture "+(++n),kind});assert.equal(cr.status,201);
 const id=(await cr.json() as any).creation.id;
 const v=await call("POST",`/creations/${id}/versions`,{baseVersionId:null,files,summary:"Candidate"});assert.equal(v.status,201);
 const version=(await v.json() as any).version.id;return {id,version,url:`/creations/${id}/versions/${version}/source-package`};
}
function unzip(buf:Buffer){const out=new Map<string,Buffer>();for(let at=0;buf.readUInt32LE(at)===0x04034b50;){const method=buf.readUInt16LE(at+8),size=buf.readUInt32LE(at+18),nl=buf.readUInt16LE(at+26),ex=buf.readUInt16LE(at+28);const name=buf.subarray(at+30,at+30+nl).toString();const body=buf.subarray(at+30+nl+ex,at+30+nl+ex+size);out.set(name,method===8?inflateRawSync(body):body);at+=30+nl+ex+size;}return out;}
test("owner exact source version ZIP includes manifest and hashes; identical request remains identical after subsequent edit",async()=>{
 const html="<!doctype html><h1>v1</h1>",js="console.log('old');";
 writeFileSync(path.join(root,"demo/index.html"),html);writeFileSync(path.join(root,"demo/app.js"),js);
 const target=await make([file("demo/app.js",js),file("demo/index.html",html)]);
 const first=await call("GET",target.url);assert.equal(first.status,200);assert.equal(first.headers.get("content-type"),"application/zip");assert.equal(first.headers.get("cache-control"),"private, no-store");
 const bytes=Buffer.from(await first.arrayBuffer()),zip=unzip(bytes),manifest=JSON.parse(zip.get("ollobu-delivery.json")!.toString());
 assert.equal(manifest.versionId,target.version);assert.equal(manifest.kind,"source-only");assert.deepEqual(manifest.qualification,{build:"not-run",tests:"not-run",signing:"not-run",publication:"not-run"});
 assert.deepEqual([...zip.keys()].sort(),["demo/app.js","demo/index.html","ollobu-delivery.json"]);
 for(const row of manifest.files){assert.equal(sha(zip.get(row.path)!),row.sha256);assert.equal(zip.get(row.path)!.byteLength,row.bytes);}
 saveText(bot.id,"demo/index.html","<h1>v2</h1>",sha(html));
 const v2=await call("POST",`/creations/${target.id}/versions`,{baseVersionId:target.version,files:[file("demo/index.html","<h1>v2</h1>")]});assert.equal(v2.status,201);
 const second=await call("GET",target.url);assert.equal(second.status,200);assert.deepEqual(Buffer.from(await second.arrayBuffer()),bytes);
 assert.equal((await call("GET",target.url,undefined,1)).status,404);
 const current=await call("GET",`/creations/${target.id}`);assert.equal((await current.json() as any).creation.currentVersionId,(await v2.json() as any).version.id);
});
test("missing source or unverifiable digest never substitutes current file or returns partial ZIP",async()=>{
 writeFileSync(path.join(root,"demo/plain.txt"),"actual");writeFileSync(path.join(root,"demo/valid.txt"),"valid");
 for(const bad of [{...file("demo/plain.txt","old")},{...file("demo/plain.txt","actual"),digest:null},{...file("demo/missing.txt","absent")}]){
  const t=await make([file("demo/valid.txt","valid"),bad]);const r=await call("GET",t.url);assert.equal(r.status,409);assert.equal((await r.json() as any).code,"source_unavailable");assert.notEqual(r.headers.get("content-type"),"application/zip");
 }
});
test("unsafe/unsupported source entries, duplicate case paths, manifest collisions and non-apps are rejected",async()=>{
 for(const bad of [{...file("../outside","x")},{...file("demo/.env","abc")},{...file("demo/secret.pem","abc")},{...file("demo/PLAIN.txt","actual")},{...file("ollobu-delivery.json","fake")},{...file("demo/page.html","x"),kind:"page"}]){
 const t=await make([file("demo/plain.txt","actual"),bad]);assert.equal((await call("GET",t.url)).status,400);
 }
 writeFileSync(path.join(root,"demo/binary.bin"),Buffer.from([0,255,1]));
 const binary=await make([{...file("demo/binary.bin",""),digest:sha(Buffer.from([0,255,1])),bytes:3}]);assert.equal((await call("GET",binary.url)).status,409);
 const notApp=await make([file("demo/plain.txt","actual")],"document");assert.equal((await call("GET",notApp.url)).status,400);
 const t1=await make([file("demo/plain.txt","actual")]),t2=await make([file("demo/plain.txt","actual")]);
 assert.equal((await call("GET",`/creations/${t1.id}/versions/${t2.version}/source-package`)).status,404);
 const mismatch=await api.request(t1.url,{headers:{cookie:cookies[0]!,"X-Sklubot-Account":stranger.id}});assert.equal(mismatch.status,409);
});
