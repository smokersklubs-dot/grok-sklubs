import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
const dir=mkdtempSync(path.join(tmpdir(),"ollobu-mcp-discovery-route-"));
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="mcp-discovery-synthetic-secret-000";process.env.NO_SCHEDULER="1";process.env.COMPUTER="none";process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";process.env.PUBLIC_URL="https://bots.example.test";
for(const k of ["ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE","HOSTED_MODE","MAX_BOTS"])delete process.env[k];
let calls=0;const actualFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 calls++;const url=new URL(String(input));assert.equal(url.origin+url.pathname,"https://registry.modelcontextprotocol.io/v0.1/servers");assert.equal(new Headers(init?.headers).has("authorization"),false);assert.equal(new Headers(init?.headers).has("cookie"),false);
 return Response.json({servers:[{server:{name:"io.fixture/mail",description:"Public mail discovery",version:"1.2.3",remotes:[{type:"streamable-http",url:"https://public.example.com/mcp"}]},_meta:{"io.modelcontextprotocol.registry/official":{status:"active",isLatest:true}}}],metadata:{count:1,nextCursor:null}});
};
const {api}=await import("../src/routes.js"),{db}=await import("../src/db.js");
after(()=>{globalThis.fetch=actualFetch;db.close();rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
async function request(method:string,url:string,cookie="",body?:unknown,account?:string){const r=await api.request(url,{method,headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test",cookie,...(account?{"x-sklubot-account":account}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,json:await r.json() as any,cookie:r.headers.get("set-cookie")?.split(";")[0]??""};}

test("real authenticated API exposes discovery separately and creates no account connector",async()=>{
 const endpoint="/connectors/mcp/discover?q=mail";
 assert.equal((await request("GET",endpoint)).status,401);assert.equal(calls,0);
 const a=await request("POST","/auth/signup","",{email:"a@fixture.example",name:"A",password:"password-123"});
 const b=await request("POST","/auth/signup","",{email:"b@fixture.example",name:"B",password:"password-123"});
 assert.ok(a.cookie&&b.cookie);
 const before=(await request("GET","/connectors",a.cookie)).json;
 const mismatch=await request("GET",endpoint,a.cookie,undefined,b.json.user.id);assert.equal(mismatch.status,409);assert.equal(calls,0);
 const found=await request("GET",endpoint,a.cookie);assert.equal(found.status,200);assert.equal(found.json.results[0].connectable,false);assert.equal(calls,1);
 assert.deepEqual((await request("GET","/connectors",a.cookie)).json,before);assert.ok(!(await request("GET","/connectors/catalog",a.cookie)).json.apps.some((x:any)=>x.id==="io.fixture/mail"));
 assert.equal((await request("GET",endpoint,b.cookie)).status,200);assert.equal(calls,1,"bounded cache stores only shared public metadata");
});
