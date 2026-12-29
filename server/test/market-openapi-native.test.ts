import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"market-native-"));
process.env.NO_SCHEDULER="1";
process.env.FREELLMAPI_ENABLED="0";
process.env.VOICE_LOCAL="0";
process.env.MAX_DESKTOPS="0";
process.env.OPEN_SIGNUP="1";
process.env.EMAIL_VERIFICATION="0";
process.env.SESSION_SECRET="market-native-fixture-secret";
process.env.ALLOW_PRIVATE_FETCH="1"; // isolated qualification, no external DNS or HTTP call
for (const k of ["HOSTED_MODE","SMTP_HOST","SETUP_CODE","SKLUBOT_SETUP_CODE","TURNSTILE_SITE_KEY","TURNSTILE_SECRET_KEY","ALLOWED_EMAILS"]) delete process.env[k];
const {api}=await import("../src/routes.js");
const {bots,rows}=await import("../src/store.js");
const {apiConnectors}=await import("../src/apiconnectors.js");
async function call(method:string,path:string,body?:unknown,cookie="",headers:Record<string,string>={}) {
  const r=await api.request(path,{method,headers:{"content-type":"application/json","x-sklubot-locale":"en",...(cookie?{cookie}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json().catch(()=>({}));
  return {status:r.status,data,cookie:r.headers.get("set-cookie")?.split(";")[0]??"",cache:r.headers.get("cache-control")};
}
const owner=await call("POST","/auth/signup",{email:"owner@example.org",password:"private-shade-63742!"});
const other=await call("POST","/auth/signup",{email:"other@example.org",password:"jade-valley-92468!"});
assert.equal(owner.status,200);assert.equal(other.status,200);
const bot=bots.primary(owner.data.user.id)!;
const foreign=bots.primary(other.data.user.id)!;
const payload={name:"Fixture OpenAPI",baseUrl:"https://api.example.org",botId:bot.id,endpoints:[{method:"GET",path:"/items/{id}"}]};
test("native marketplace routes preserve catalog and discovery without creating a connector",async()=>{
  assert.equal((await call("GET","/connectors/catalog",undefined,owner.cookie)).status,200);
  assert.equal((await call("GET","/connectors/mcp/discover?q=%25",undefined,owner.cookie)).status,400);
  assert.deepEqual((await call("GET","/api-connectors",undefined,owner.cookie)).data.connectors,[]);
});
test("native OpenAPI endpoint authenticates, scopes ownership, and blocks unsafe input",async()=>{
  assert.equal((await call("POST","/connectors/openapi",payload)).status,401);
  assert.equal((await call("POST","/connectors/openapi",payload,owner.cookie,{"x-sklubot-account":other.data.user.id})).status,409);
  assert.equal((await call("POST","/connectors/openapi",{...payload,botId:foreign.id},owner.cookie)).status,404);
  assert.equal((await call("POST","/connectors/openapi",{...payload,baseUrl:"https://localhost"},owner.cookie)).status,400);
  assert.equal((await call("POST","/connectors/openapi",{...payload,endpoints:[{method:"DELETE",path:"/items"}]},owner.cookie)).status,400);
  assert.deepEqual(apiConnectors.list(owner.data.user.id),[]);
});
test("API import creates an owner-only pending card; explicit approval and revocation use the native routes",async()=>{
  const result=await call("POST","/connectors/openapi",payload,owner.cookie);
  assert.equal(result.status,201);assert.equal(result.data.status,"pending");assert.equal(result.cache,"no-store");
  const id=result.data.id;
  assert.equal((await call("POST","/connectors/openapi",payload,owner.cookie)).status,409);
  const own=(await call("GET","/api-connectors",undefined,owner.cookie)).data.connectors;
  assert.equal(own.length,1);assert.equal(own[0].id,id);assert.equal(own[0].status,"pending");
  assert.deepEqual((await call("GET","/api-connectors",undefined,other.cookie)).data.connectors,[]);
  assert.equal(apiConnectors.active(owner.data.user.id).length,0);
  const row=rows.list(bot.id,bot.generation).find(x=>x.body.kind==="card"&&x.body.card.type==="apiconnector"&&x.body.card.connectorId===id)!;
  assert.ok(row);
  const action="/bots/"+bot.id+"/cards/"+row.seq+"/apiconnector";
  assert.equal((await call("POST",action,{action:"approve",token:"fixture-only"},other.cookie)).status,404);
  assert.equal((await call("POST",action,{action:"approve"},owner.cookie)).status,400);
  assert.equal((await call("POST",action,{action:"approve",token:"fixture-only"},owner.cookie)).status,200);
  assert.equal(apiConnectors.active(owner.data.user.id)[0].id,id);
  assert.equal((await call("DELETE","/api-connectors/"+id,undefined,other.cookie)).status,404);
  assert.equal((await call("DELETE","/api-connectors/"+id,undefined,owner.cookie)).status,200);
  assert.equal(apiConnectors.active(owner.data.user.id).length,0);
});
