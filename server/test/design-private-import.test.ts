import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {MIGRATIONS,migrate} from "../src/migrations/index.js";
import {privateDesignSystemsSchema} from "../src/migrations/053-private-design-systems.js";
import {parseDesignImport} from "../src/design-private-import-contract.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-design-import-"));
process.env.SESSION_SECRET="fixture-design-import-not-real";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
const {Hono}=await import("hono");
const {HttpError}=await import("../src/routeinput.js");
const {users,sections}=await import("../src/store.js");
const {registerDesignRoutes}=await import("../src/design-routes.js");
const {q}=await import("../src/db.js");
const {exportWork}=await import("../src/accountpurge.js");
await import("../src/routes.js"); // initialize the canonical runtime tables before testing account removal
const {removeAccountData}=await import("../src/account-removal.js");
const ana=users.create("design-a@example.test","Ana","fixture","fr");
const ben=users.create("design-b@example.test","Ben","fixture","en");
const body={design:"# Private fixture\n\n## Colors\nUse the selected tokens.",tokensCss:`:root { --bg:#fff; --surface:#fafafa; --fg:#121212; --accent:#336699; --muted:#555; --font-display:"Inter", sans-serif; --font-body:system-ui; --radius:12px; }`,provenance:"Original synthetic fixture / permission granted",confirmRights:true};
const stamp=(d:DatabaseSync)=>d.prepare("PRAGMA user_version").get()?.user_version;
test("strict projection: seven valid tokens, extra inert, invalid values/code/remote CSS blocked",()=>{
 const p=parseDesignImport(body);assert.equal(p.name,"Private fixture");assert.equal(p.ignored,1);assert.equal(p.tokens.bg,"#ffffff");assert.equal(p.tokens.fontDisplay,"Inter, sans-serif");
 for(const bad of [{...body,confirmRights:false},{...body,design:"<script>alert(1)</script>"},{...body,design:"x".repeat(49_000)},{...body,tokensCss:body.tokensCss.replace("--fg:#121212","--fg:url(https://evil.invalid)")},{...body,tokensCss:body.tokensCss.replace("--font-body:system-ui","--font-body:var(--other)")},{...body,tokensCss:body.tokensCss.replace("--radius:12px","--fg:#fff")},{...body,tokensCss:body.tokensCss+"body{display:none}"},{...body,tokensCss:body.tokensCss.replace("--surface","#surface")},{...body,sourceUrl:"https://evil.invalid"}])assert.throws(()=>parseDesignImport(bad),/design.err.import/);
});
test("migration V53 preserves existing rows, fails closed for false stamp and rolls back a throwing step",()=>{
 const d=new DatabaseSync(":memory:");try {
  migrate(d,":memory:",MIGRATIONS.filter(m=>m.version<=52));
  d.exec("INSERT INTO users(id,email,name,pass_hash,created_at) VALUES('fixture','x@example.test','Keep','hash',1)");
  const row=d.prepare("SELECT * FROM users WHERE id='fixture'").get();
  assert.throws(()=>migrate(d,":memory:",[{version:53,name:"fixture rollback",up(db){privateDesignSystemsSchema(db);throw Error("synthetic fail");}}]),/rolled back/);
  assert.equal(stamp(d),52);assert.equal(d.prepare("SELECT name FROM sqlite_master WHERE name='design_private_systems'").get(),undefined);
  assert.deepEqual(migrate(d,":memory:").applied,["53-private-design-systems","54-composio-auth"]);assert.equal(stamp(d),54);
  assert.deepEqual(d.prepare("SELECT * FROM users WHERE id='fixture'").get(),row);
  assert.deepEqual(migrate(d,":memory:").applied,[]);
  d.exec("DROP TABLE design_private_systems; CREATE TABLE design_private_systems(id TEXT)");
  const before=d.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
  assert.throws(()=>migrate(d,":memory:"),/lineage mismatch/);assert.deepEqual(d.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(),before);
 }finally{d.close();}
});
const app=(u:{id:string})=>{
 const a=new Hono<{Variables:{user:never}}>();a.onError((e,c)=>e instanceof HttpError?c.json({error:e.message},e.status):c.json({error:"Internal fixture error"},500));a.use("*",async(c,next)=>{c.set("user",users.byId(u.id) as never);await next();});
 registerDesignRoutes(a as never,{localOnly:true});return a;
};
const A=app(ana),B=app(ben);
async function call(a:typeof A,method:string,url:string,data?:unknown){
 const r=await a.request(url,{method,headers:{"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});return {status:r.status,json:await r.json()};
}
test("owner can preview and save exact import; foreign reads/remove fail and account/section partition stays private",async()=>{
 const preview=await call(A,"POST","/design/systems/preview-import",body);assert.equal(preview.status,200);
 assert.equal((await call(A,"POST","/design/systems/import",body)).status,400,"save requires fingerprint");
 const input={...body,previewFingerprint:preview.json.preview.fingerprint};
 assert.equal((await call(A,"POST","/design/systems/import",{...input,design:"# Changed"})).status,400);
 const saved=await call(A,"POST","/design/systems/import",input);assert.equal(saved.status,201);const id=saved.json.system.id;
 assert.equal((await call(A,"POST","/design/systems/import",input)).json.system.id,id,"same import deduplicated");
 assert.equal((await call(A,"GET","/design/systems/"+id)).json.system.design,body.design);
 assert.equal((await call(B,"GET","/design/systems/"+id)).status,404);
 assert.equal((await call(B,"GET","/design/systems")).json.systems.some((x:any)=>x.id===id),false);
 assert.equal((await call(B,"DELETE","/design/systems/"+id)).status,404);
 assert.equal(exportWork(ana.id,[]).privateDesignSystems.length,1);assert.equal(exportWork(ben.id,[]).privateDesignSystems.length,0);
 const doc={v:1,width:800,height:600,pages:[{id:"p1",name:"Cover",background:"#ffffff",nodes:[{id:"text",type:"text",x:20,y:20,w:200,h:100,text:"Hello",fill:"#000",fontFamily:"Arial",fontSize:48}]}]};
 const created=await call(A,"POST","/design/docs",{title:"Fixture",studio:"graphic",systemId:id,doc});assert.equal(created.status,200);
 const designId=created.json.design.id;
 const proposal=await call(A,"POST","/design/docs/"+designId+"/assist",{kind:"system",pageId:"p1",systemId:id});assert.equal(proposal.status,200);assert.ok(proposal.json.proposal,"imported tokens generate actual proposal");
 const acceptance=await call(A,"POST","/design/proposals/"+proposal.json.proposal.id+"/accept");assert.equal(acceptance.status,200);
 const actual=acceptance.json.design.doc.pages[0].nodes[0];assert.equal(actual.fontFamily,"Inter, sans-serif");
 assert.equal((await call(A,"DELETE","/design/systems/"+id)).status,409,"cannot orphan saved design");
 assert.equal((await call(A,"DELETE","/design/docs/"+designId)).status,200);
 assert.equal((await call(A,"DELETE","/design/systems/"+id)).status,200);
 assert.equal((await call(A,"GET","/design/systems/"+id)).status,404);
 const section=sections.create(ana.id,"Fixture section");const sid=section.id;
 const scoped={...body,sectionId:sid};const sp=await call(A,"POST","/design/systems/preview-import",scoped);
 const si=await call(A,"POST","/design/systems/import",{...scoped,previewFingerprint:sp.json.preview.fingerprint});assert.equal(si.status,201);
 const scopedId=si.json.system.id;
 assert.equal((await call(A,"GET","/design/systems/"+scopedId)).status,404);
 assert.equal((await call(A,"GET","/design/systems/"+scopedId+"?sectionId="+sid)).status,200);
 assert.equal((await call(B,"GET","/design/systems/"+scopedId+"?sectionId="+sid)).status,404);
 const bb=await call(B,"POST","/design/systems/import",input);assert.equal(bb.status,201);assert.notEqual(bb.json.system.id,id);
 await removeAccountData(ana.id);assert.equal(q.get<{n:number}>("SELECT COUNT(*) AS n FROM design_private_systems WHERE user_id=?",ana.id)?.n,0);
 assert.equal((await call(B,"GET","/design/systems/"+bb.json.system.id)).status,200,"another account retains its own import");
});
