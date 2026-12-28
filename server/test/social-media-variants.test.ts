import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-media-variant-"));
process.env.SESSION_SECRET="fixture-social-media-variant-not-production";
process.env.NO_SCHEDULER="1";
process.env.SOCIAL_SANDBOX="1";
process.env.SOCIAL_REMOTE_NETWORKS="sandbox";
const {socialStudio}=await import("../src/migrations/social-studio-candidate.js");
const {createSocialStore}=await import("../src/social-store.js");
const {createPublisher}=await import("../src/social-publisher.js");
const {sandboxState}=await import("../src/social-net-sandbox.js");
const {NETWORKS}=await import("../src/social-registry.js");

function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('owner_A'),('owner_B');");
 socialStudio(db);
 const store=createSocialStore(db), owner="owner_A";
 const a=store.accounts.upsert(owner,"sandbox",{externalId:"A",handle:"@a",displayName:"A",creds:{token:"fixture"}});
 const b=store.accounts.upsert(owner,"sandbox",{externalId:"B",handle:"@b",displayName:"B",creds:{token:"fixture"}});
 const pic=store.media.add(owner,{source:"library",ref:"bot:uploads/pic.png",name:"pic.png",mime:"image/png",kind:"image",bytes:100});
 const video=store.media.add(owner,{source:"library",ref:"bot:uploads/clip.mp4",name:"clip.mp4",mime:"video/mp4",kind:"video",bytes:200});
 const stranger=store.media.add("owner_B",{source:"library",ref:"foreign:uploads/private.png",name:"private.png",mime:"image/png",kind:"image"});
 return {db,store,owner,a,b,pic,video,stranger};
}
const item=(id:string,alt="Fixture")=>({id,alt});
const due=()=>new Date(Date.now()-60000).toISOString();

test("account variants inherit, replace or deliberately omit media; previews only use owner media",()=>{
 const {store,owner,a,b,pic,video,stranger}=fixture();
 const p=store.posts.create(owner,{text:"Fixture",media:[item(pic.id)],accounts:[a.id,b.id],variants:{[b.id]:{media:[item(video.id)]}}},"user");
 assert.equal(p.media[0].name,"pic.png");
 const ad=p.deliveries.find(d=>d.accountId===a.id)!;
 const bd=p.deliveries.find(d=>d.accountId===b.id)!;
 assert.equal(ad.variant.media,undefined,"omission inherits post media");
 assert.equal(bd.variant.media![0].id,video.id);
 assert.equal(bd.variant.media![0].alt,"Fixture");
 assert.equal(bd.variant.media![0].name,"clip.mp4");
 assert.equal(bd.variant.media![0].mime,"video/mp4");
 assert.equal(bd.variant.media![0].kind,"video");
 assert.equal(typeof bd.variant.media![0].url,"string");
 const old=store.pub.post(owner,p.id)!;
 assert.equal(store.pub.payload(old,store.pub.delivery(p.id,a.id)!).media[0].name,"pic.png");
 assert.equal(store.pub.payload(old,store.pub.delivery(p.id,b.id)!).media[0].name,"clip.mp4");
 const empty=store.posts.update(owner,p.id,p.revision,{variants:{[b.id]:{media:[]}}},"user");
 assert.deepEqual(empty.deliveries.find(d=>d.accountId===b.id)!.variant.media,[]);
 assert.equal(store.pub.payload(store.pub.post(owner,p.id)!,store.pub.delivery(p.id,b.id)!).media.length,0);
 const reset=store.posts.update(owner,p.id,empty.revision,{variants:{[b.id]:{}}},"user");
 assert.equal(reset.deliveries.find(d=>d.accountId===b.id)!.variant.media,undefined);
 assert.equal(store.pub.payload(store.pub.post(owner,p.id)!,store.pub.delivery(p.id,b.id)!).media[0].name,"pic.png");
 assert.throws(()=>store.posts.update(owner,p.id,reset.revision,{variants:{[b.id]:{media:[item(stranger.id)]}}},"user"),/Unknown media/);
 assert.equal(store.posts.view(owner,p.id)!.revision,reset.revision);
 assert.throws(()=>store.posts.update(owner,p.id,reset.revision,{variants:{[b.id]:{media: "bad"} as any}},"user"),/media/i);
 assert.throws(()=>store.posts.update(owner,p.id,reset.revision,{variants:{[b.id]:{media:[item(pic.id,"x".repeat(1501))]}}},"user"),/ALT text/);
 assert.equal(store.posts.view("owner_B",p.id),null);
});

test("effective per-account media hash revokes exactly its changed approval and survives private store re-open",async()=>{
 const {db,store,owner,a,b,pic,video}=fixture();
 const p=store.posts.create(owner,{text:"Fixture",media:[item(pic.id)],accounts:[a.id,b.id],scheduledAt:due(),variants:{[b.id]:{media:[item(video.id)]}}},"user");
 store.posts.requestApproval(owner,p.id,"user");
 const ok=store.posts.decide(owner,p.id,"approved","user:"+owner);
 const before=new Map(ok.deliveries.map(d=>[d.accountId,d]));
 const revised=store.posts.update(owner,p.id,ok.revision,{variants:{[a.id]:{media:[]}}},"user");
 const after=new Map(revised.deliveries.map(d=>[d.accountId,d]));
 assert.notEqual(after.get(a.id)!.contentHash,before.get(a.id)!.contentHash);
 assert.equal(after.get(a.id)!.status,"draft");
 assert.equal(after.get(a.id)!.approval?.status,"revoked");
 assert.equal(after.get(b.id)!.contentHash,before.get(b.id)!.contentHash);
 assert.equal(after.get(b.id)!.status,"scheduled");
 assert.equal(after.get(b.id)!.approval?.status,"approved");
 // The real store preserves the effective media on a separate read.
 assert.deepEqual(createSocialStore(db).posts.view(owner,p.id),revised);
 sandboxState.calls=0;
 const actual:string[][]=[];const mod=NETWORKS.sandbox, orig=mod.publish;
 mod.publish=async (_http,acct,payload)=>{ actual.push([acct.externalId,...payload.media.map(m=>m.name!)]); return {externalId:"fixture-"+acct.externalId,status:"published"};};
 try{
  const publisher=createPublisher(store,async()=>{throw Error("No external HTTP allowed");});
  assert.deepEqual(await publisher.tick(),["published"]);
  assert.deepEqual(actual,[["B","clip.mp4"]]);
  store.posts.requestApproval(owner,p.id,"user");
  store.posts.decide(owner,p.id,"approved","user:"+owner);
  assert.deepEqual(await publisher.tick(),["published"]);
  assert.deepEqual(actual,[["B","clip.mp4"],["A"]]);
  assert.deepEqual(await publisher.tick(),[]);
  const latest=store.posts.view(owner,p.id)!;
  assert.throws(()=>store.posts.update(owner,p.id,latest.revision,{variants:{[b.id]:{media:[item(pic.id)]}}},"user"),/already sent|published/i);
  assert.equal(store.posts.view(owner,p.id)!.revision,latest.revision);
 }finally{mod.publish=orig;}
});

test("owner-scoped real REST draft and library previews persist media overrides without remote mode",async()=>{
 delete process.env.SOCIAL_REMOTE_NETWORKS;
 const {api}=await import("../src/routes.js");
 const {users,bots}=await import("../src/store.js");
 const {social}=await import("../src/social-service.js");
 const {storeBytes}=await import("../src/computer.js");
 const {createSession,SESSION_COOKIE}=await import("../src/auth.js");
 const a=users.create("media-variant-owner@example.invalid","Fixture owner","unused");
 const b=users.create("media-variant-other@example.invalid","Fixture other","unused");
 const botA=bots.create(a.id,{name:"Media owner"}),botB=bots.create(b.id,{name:"Media other"});
 const account=social.accounts.upsert(a.id,"sandbox",{externalId:"sb_owner",handle:"@a",displayName:"A",creds:{token:"fixture"}});
 // An original one-pixel PNG fixture (no client media).
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=","base64");
 const af=storeBytes(botA.id,"uploads","owner.png",png),bf=storeBytes(botB.id,"uploads","other.png",png);
 const tokenA=SESSION_COOKIE+"="+createSession(a.id).token,tokenB=SESSION_COOKIE+"="+createSession(b.id).token;
 const call=async(method:string,path:string,token:string,body?:unknown)=>{
  const r=await api.request(path,{method,headers:{cookie:token,...(body===undefined?{}:{"content-type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,json:await r.json().catch(()=>null)};
 };
 const mine=await call("POST","/social/media",tokenA,{botId:botA.id,path:af.path});
 const other=await call("POST","/social/media",tokenB,{botId:botB.id,path:bf.path});
 assert.equal(mine.status,201);assert.equal(other.status,201);
 const create=await call("POST","/social/posts",tokenA,{text:"Local fixture",accounts:[account.id],variants:{[account.id]:{media:[item(mine.json.media.id)]}}});
 assert.equal(create.status,201);
 const id=create.json.post.id, route="/social/posts/"+id;
 const opened=await call("GET",route,tokenA);
 assert.equal(opened.status,200);
 assert.equal(opened.json.post.deliveries[0].variant.media[0].name,"owner.png");
 assert.match(opened.json.post.deliveries[0].variant.media[0].url,/^\/api\/social\/media\//);
 assert.equal((await api.request(opened.json.post.deliveries[0].variant.media[0].url.replace(/^\/api/,""),{headers:{cookie:tokenA}})).status,200);
 assert.equal((await api.request(opened.json.post.deliveries[0].variant.media[0].url.replace(/^\/api/,""),{headers:{cookie:tokenB}})).status,404);
 assert.equal((await call("GET",route,tokenB)).status,404);
 const foreign=await call("PUT",route,tokenA,{expectedRevision:opened.json.post.revision,variants:{[account.id]:{media:[item(other.json.media.id)]}}});
 assert.equal(foreign.status,400);
 const saved=await call("PUT",route,tokenA,{expectedRevision:opened.json.post.revision,variants:{[account.id]:{media:[]}}});
 assert.equal(saved.status,200);
 assert.deepEqual((await call("GET",route,tokenA)).json.post.deliveries[0].variant.media,[]);
 assert.equal((await call("POST",route+"/request-approval",tokenA)).status,403);
 assert.equal(sandboxState.calls,0);
});
