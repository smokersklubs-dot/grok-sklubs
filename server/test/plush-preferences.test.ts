import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-plush-pref-"));
process.env.SESSION_SECRET="test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";
process.env.PUBLIC_URL="https://bots.example.test";
delete process.env.HOSTED_MODE;
delete process.env.MAX_BOTS;
const {api}=await import("../src/routes.js");
const {bots}=await import("../src/store.js");
const {validPlushSelection}=await import("../src/plush-preferences.js");
const {q}=await import("../src/db.js");
const cookies:Record<string,string>={};
async function call(who:string,method:string,url:string,body?:unknown){
 const r=await api.request(url,{method,headers:{"content-type":"application/json",origin:"https://bots.example.test",host:"bots.example.test",cookie:cookies[who]??""},body:body===undefined?undefined:JSON.stringify(body)});
 const cookie=r.headers.get("set-cookie");if(cookie)cookies[who]=cookie.split(";")[0];
 return {status:r.status,json:await r.json() as any};
}
test("all 216 shape/color choices are accepted, unknown or additional fields are rejected",()=>{
 const colors=["violet","mint","sky","rose","cherry","orange","sun","emerald","turquoise","midnight","pearl","charcoal"];
 for(let i=1;i<=18;i++)for(const colorId of colors)assert.equal(validPlushSelection({shapeId:String(i).padStart(2,"0"),colorId}),true);
 for(const v of [null,{shapeId:"19",colorId:"mint"},{shapeId:"01",colorId:"unknown"},{shapeId:"01",colorId:"mint",url:"https://example.test"}])assert.equal(validPlushSelection(v),false);
});
test("owner preference is durable, isolated, explicit, and never changes the native character",async()=>{
 const a=await call("a","POST","/auth/signup",{name:"Alice",email:"alice@example.test",password:"password123"});
 const b=await call("b","POST","/auth/signup",{name:"Bob",email:"bob@example.test",password:"password123"});
 assert.equal(a.status,200);assert.equal(b.status,200);
 const uid=a.json.user.id,bot=bots.list(uid).find(x=>x.kind==="agent")!;
 assert.ok(bot);
 const url="/bots/"+bot.id+"/plush-preference";
 const original=bots.byId(bot.id)!.character;
 assert.equal((await call("","GET",url)).status,401);
 assert.equal((await call("b","GET",url)).status,404);
 assert.equal((await call("b","PUT",url,{selection:{shapeId:"18",colorId:"mint"}})).status,404);
 assert.deepEqual((await call("a","GET",url)).json,{configured:false,selection:null,updatedAt:null});
 const selection={shapeId:"18",colorId:"charcoal"};
 assert.equal((await call("a","PUT",url,{selection})).status,200);
 assert.deepEqual((await call("a","GET",url)).json.selection,selection);
 assert.equal(q.get<{shape_id:string}>("SELECT shape_id FROM plush_preferences WHERE user_id=? AND bot_id=?",uid,bot.id)?.shape_id,"18");
 assert.equal((await call("a","PUT",url,{selection:{shapeId:"99",colorId:"mint"}})).status,400);
 assert.deepEqual((await call("a","GET",url)).json.selection,selection);
 assert.deepEqual(bots.byId(bot.id)!.character,original);
 assert.equal((await call("a","PUT",url,{selection:null})).status,200);
 const cleared=(await call("a","GET",url)).json;
 assert.equal(cleared.configured,true);assert.equal(cleared.selection,null);
 assert.deepEqual(bots.byId(bot.id)!.character,original);
});
