import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-specialist-access-"));
process.env.DB_PATH=":memory:";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.SESSION_SECRET="specialist-local-test-secret";process.env.HOSTED_MODE="0";process.env.BOT_CREATE_PER_DAY="30";
for(const k of ["OPENAI_API_KEY","ANTHROPIC_API_KEY","XAI_API_KEY","MODEL_API_KEY","FALLBACK_MODEL","FALLBACK_MODELS","AUX_MODEL"])process.env[k]="";
// Load the native route graph in the same order as bot-defaults/recruiter tests.
await import("../src/routes.js");
const {q}=await import("../src/db.js");const {bots,rows,users,policies}=await import("../src/store.js");
const {botTools}=await import("../src/agent/tools-team.js");const {createRecruit,recruitTools}=await import("../src/agent/recruit.js");
const {connectorAllowedFor,setConnectorBotAccess}=await import("../src/connectorbots.js");
const {bindCall}=await import("../src/agent/bind.js");const {judge}=await import("../src/agent/loop.js");
const create=botTools.find(t=>t.spec.name==="bot_create")!;
const propose=recruitTools.find(t=>t.spec.name==="bot_propose")!;
const owner=users.create("specialist-test@example.test","Owner","unused","en"),other=users.create("other-specialist@example.test","Other","unused","en");
const maker=bots.create(owner.id,{name:"Coordinator",primary:true,autonomy:"trusted"}), foreign=bots.create(other.id,{name:"Foreign",primary:true});
const connector=(id:string,userId=owner.id)=>q.run("INSERT INTO connectors(id,user_id,name,url,created_at) VALUES(?,?,?,?,?)",id,userId,id,"https://fixture.invalid/mcp",Date.now());
connector("deny");connector("selected");connector("all");connector("foreign",other.id);
setConnectorBotAccess(owner.id,"deny",true,{[maker.id]:false},new Set([maker.id]));
setConnectorBotAccess(owner.id,"selected",false,{[maker.id]:true},new Set([maker.id]));
const context=(bot=bots.byId(maker.id)!,user=owner)=>({bot,user,depth:0,signal:new AbortController().signal});
const args=(name:string)=>({name,role:"Specialist",instructions:"Work on synthetic fixtures only."});
const current=()=>bots.byId(maker.id)!;
function permissions(groups:string[],preset?:string){bots.patch(maker.id,{disabledTools:groups,character:{...current().character,permissionPreset:preset??"standard"}});}

test("an agent-created specialist inherits the maker's disabled tools and denied connector, not its positive selection or another tenant",async()=>{
 permissions(["shell"],"discret");
 const result=await create.run(args("Child"),context());assert.equal(result.isError,undefined);
 const child=bots.byName(owner.id,"Child")!;
 for(const g of ["shell","apps","video","images","reach"])assert.ok(child.disabledTools.includes(g as any),g);
 assert.equal(connectorAllowedFor("deny",child.id),false);assert.equal(connectorAllowedFor("selected",child.id),false);assert.equal(connectorAllowedFor("foreign",child.id),false);
 assert.equal(connectorAllowedFor("all",child.id),false,"an apps-disabled maker grants no existing connector to the new bot");
 const next=await create.run(args("Grandchild"),context(child));assert.equal(next.isError,undefined);
 const grandchild=bots.byName(owner.id,"Grandchild")!;assert.equal(connectorAllowedFor("deny",grandchild.id),false);assert.ok(grandchild.disabledTools.includes("apps"));
});
test("direct creation cannot bypass its single-use owner decision under an old always rule",()=>{
 permissions([]);policies.set(owner.id,"bot_create","always_allow");
 const t={bot:current(),user:owner,tainted:false,builtin:new Map([["bot_create",create]]),remote:new Map()} as any;
 const v=judge(t,{type:"tool_use",name:"bot_create",id:"new",input:args("No silent creation")});
 assert.equal(v.kind,"ask");if(v.kind==="ask"){assert.equal(v.once,true);assert.equal(v.fixed,true);}
});
test("the bound creation cannot gain rights when the maker is changed during the owner's wait",async()=>{
 permissions(["shell"]);const c={type:"tool_use" as const,name:"bot_create",id:"waiting",input:args("Bound")};
 await bindCall({bot:current(),user:owner} as any,c);
 permissions(["computer"]);connector("late-added");
 const result=await create.run(c.input,context());assert.equal(result.isError,undefined);
 const child=bots.byName(owner.id,"Bound")!;assert.ok(child.disabledTools.includes("shell"));assert.ok(child.disabledTools.includes("computer"));
 assert.equal(connectorAllowedFor("late-added",child.id),false);assert.equal(connectorAllowedFor("all",child.id),true);
});
test("a revoked team permission or cross-tenant maker cannot create a specialist",async()=>{
 permissions([]);const old=context();permissions(["team"]);
 assert.equal((await create.run(args("Revoked"),old)).isError,true);assert.equal(bots.byName(owner.id,"Revoked"),null);
 assert.equal((await create.run(args("Foreign spoof"),context(foreign,owner))).isError,true);assert.equal(bots.byName(owner.id,"Foreign spoof"),null);
 permissions([]);
});
test("recruiter card keeps the proposal restriction, applies additional live revocations, and cannot be answered twice",async()=>{
 permissions(["files"]);const result=await propose.run({...args("Recruit"),role:"Unique recruitment role",why:"recurring work",task:"synthetic",user_asked:true},context());assert.equal(result.isError,undefined);
 const row=rows.list(maker.id,current().generation,100).find(r=>r.body.kind==="card"&&r.body.card.type==="recruit")!;
 rows.updateCard(current(),row.generation,row.seq,k=>k.type==="recruit"?{...k,boardRole:"chore"}:k); // avoid starting a real turn
 const stored=rows.get(maker.id,row.generation,row.seq)!;assert.ok(stored.body.kind==="card"&&stored.body.card.type==="recruit");if(stored.body.kind!=="card"||stored.body.card.type!=="recruit")throw Error("missing card");
 permissions(["computer"]);setConnectorBotAccess(owner.id,"all",true,{[maker.id]:false},new Set([maker.id]));
 const created=createRecruit(current(),owner,row.seq,stored.body.card,{});assert.equal(created.ok,true);if(!created.ok)throw Error(created.error);
 assert.ok(created.bot.disabledTools.includes("computer"));assert.ok(created.bot.disabledTools.includes("files"));assert.equal(connectorAllowedFor("all",created.bot.id),false);
 const duplicate=createRecruit(current(),owner,row.seq,stored.body.card,{name:"Second from same card"});assert.equal(duplicate.ok,false);assert.equal(bots.byName(owner.id,"Second from same card"),null);
});
