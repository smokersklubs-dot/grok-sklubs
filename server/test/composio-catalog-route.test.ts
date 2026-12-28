import assert from "node:assert/strict";import {mkdtempSync,rmSync} from "node:fs";import {tmpdir} from "node:os";import path from "node:path";import {after,test} from "node:test";
const dir=mkdtempSync(path.join(tmpdir(),"ollobu-composio-catalog-route-"));
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="composio-catalog-synthetic-secret-000";process.env.NO_SCHEDULER="1";process.env.COMPUTER="none";process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";process.env.PUBLIC_URL="https://bots.example.test";
for(const k of ["ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE","HOSTED_MODE","MAX_BOTS","OLLOBU_COMPOSIO_CATALOG_ENABLED","OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY"])delete process.env[k];
let calls=0;const actualFetch=globalThis.fetch,placeholder="ak_fixture_scoped_read_only";
globalThis.fetch=async(input,init)=>{calls++;assert.equal(new URL(String(input)).origin+new URL(String(input)).pathname,"https://backend.composio.dev/api/v3.1/toolkits");const h=new Headers(init?.headers);assert.equal(h.get("x-api-key"),placeholder);assert.equal(h.has("cookie"),false);return Response.json({items:[{slug:"fixture_mail",name:"Fixture mail",type:"native",access:"all",toolkit_type:"api",is_local_toolkit:false,meta:{description:"Public mail",tools_count:3}}],next_cursor:null,total_items:1});};
const {api}=await import("../src/routes.js"),{db}=await import("../src/db.js");
after(()=>{globalThis.fetch=actualFetch;delete process.env.OLLOBU_COMPOSIO_CATALOG_ENABLED;delete process.env.OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY;db.close();rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
async function request(method:string,url:string,cookie="",body?:unknown,account?:string){const r=await api.request(url,{method,headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test",cookie,...(account?{"x-sklubot-account":account}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,json:await r.json().catch(()=>null) as any,cookie:r.headers.get("set-cookie")?.split(";")[0]??""};}

test("real authenticated catalogue disabled by default, operator opt-in, no connected account or custom connector mutation",async()=>{
 const endpoint="/connectors/composio/catalog";
 assert.equal((await request("GET",endpoint)).status,401);assert.equal(calls,0);
 const a=await request("POST","/auth/signup","",{email:"a@fixture.example",name:"Owner",password:"password-123"}),b=await request("POST","/auth/signup","",{email:"b@fixture.example",name:"Member",password:"password-123"});assert.ok(a.cookie&&b.cookie);
 assert.equal((await request("GET",endpoint,a.cookie)).json.enabled,false);assert.equal((await request("GET",endpoint,b.cookie)).json.enabled,false);assert.equal(calls,0);
 assert.equal((await request("POST",endpoint,a.cookie,{key:placeholder})).status,404);assert.equal(calls,0);
 const before=(await request("GET","/connectors",a.cookie)).json;
 process.env.OLLOBU_COMPOSIO_CATALOG_ENABLED="1";process.env.OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY=placeholder;
 assert.equal((await request("GET",endpoint,a.cookie,undefined,b.json.user.id)).status,409);assert.equal(calls,0);
 const result=await request("GET",endpoint,a.cookie);assert.equal(result.status,200);assert.equal(result.json.results[0].connectable,false);assert.doesNotMatch(JSON.stringify(result.json),/ak_fixture/);assert.equal(calls,1);
 assert.equal((await request("GET",endpoint,b.cookie)).status,200);assert.equal(calls,1);assert.deepEqual((await request("GET","/connectors",a.cookie)).json,before);assert.ok(!(await request("GET","/connectors/catalog",a.cookie)).json.apps.some((x:any)=>x.id==="fixture_mail"));
});
