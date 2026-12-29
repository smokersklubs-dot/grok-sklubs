import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ollobu-mcp-revocation-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "fixture-not-a-production-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "0";
process.env.DEFAULT_MODEL = process.env.AUX_MODEL = "mcp-fence-fixture:local";
for (const k of ["OPENAI_API_KEY","ANTHROPIC_API_KEY","XAI_API_KEY","FALLBACK_MODEL","FALLBACK_MODELS"]) process.env[k] = "";
const {registerProvider}=await import("../src/llm/index.js");
registerProvider({id:"mcp-fence-fixture",label:"Local fixture",models:["local"],available:()=>true,async runTurn(){return {content:[{type:"text",text:"local test only"}],stopReason:"end",model:"local",usage:{inputTokens:1,outputTokens:1,cachedTokens:0}};}});
const { users, bots, rows } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { authenticate, apiKeys, registerBotApi, waitReply } = await import("../src/botapi.js");
const { callBotTool, handleBotMcp } = await import("../src/botmcp.js");
const app = new Hono(); registerBotApi(app, handleBotMcp);
const owner = users.create("mcp-revoke@example.test", "Owner", "unused", "en");
const bot = bots.create(owner.id, {name:"Agent",model:process.env.DEFAULT_MODEL});
const text = "private result produced after the owner revoked access";
function heldReply(){
  const request = rows.append(bot,{kind:"message",role:"user",text:"fixture request"},0);
  const draft = rows.append(bot,{kind:"message",role:"assistant",text:"draft",streaming:true},0);
  const complete=()=>rows.rewrite(bot,draft.generation,draft.seq,{kind:"message",role:"assistant",text});
  return {request,complete};
}
const sleep = (ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
test("MCP call awaiting a reply cannot return new private data after revocation",async()=>{
  const grant=apiKeys.create(owner,bot,"MCP",["read"]), c=authenticate("Bearer "+grant.secret,"fixture-1");
  const {request,complete}=heldReply();
  const pending=callBotTool(c,"wait_reply",{seq:request.seq,timeout_seconds:3},new AbortController().signal);
  assert.ok(apiKeys.revoke(owner,bot,grant.key.id));complete();
  const response=await pending;
  assert.equal(response.isError,true);assert.ok(!JSON.stringify(response).includes(text));
});
test("REST awaiting a reply cannot return new private data after revocation",async()=>{
  const grant=apiKeys.create(owner,bot,"REST",["read"]);
  const {request,complete}=heldReply();
  const pending=app.request(`/v1/bot/messages/${request.seq}/wait?timeout=3`,{headers:{authorization:"Bearer "+grant.secret}});
  await sleep(100);assert.ok(apiKeys.revoke(owner,bot,grant.key.id));complete();
  const response=await pending;
  assert.equal(response.status,401);assert.ok(!(await response.text()).includes(text));
});
test("an authorized wait returns the completed answer; a scope withdrawn in flight is refused",async()=>{
  const grant=apiKeys.create(owner,bot,"Scoped",["read","tasks"]),c=authenticate("Bearer "+grant.secret,"fixture-3");
  const first=heldReply();const ok=waitReply(c,first.request.seq,3);first.complete();assert.equal((await ok).reply,text);
  const second=heldReply();const denied=waitReply(c,second.request.seq,3);
  q.run("UPDATE bot_api_keys SET scopes=? WHERE id=?",JSON.stringify(["tasks"]),grant.key.id);second.complete();
  await assert.rejects(denied,{code:"scope"});
});
test("a board task does not start when its accepted caller has since been revoked",async()=>{
  const grant=apiKeys.create(owner,bot,"Task",["tasks"]),c=authenticate("Bearer "+grant.secret,"fixture-4");
  assert.ok(apiKeys.revoke(owner,bot,grant.key.id));
  const response=await callBotTool(c,"create_board_task",{title:"must not exist"},new AbortController().signal);
  assert.equal(response.isError,true);const {board}=await import("../src/workboard.js");
  assert.ok(!board.view(owner.id).tasks.some(t=>t.title==="must not exist"));
});

test("the official MCP transport fences a team's hidden target even before sending a late answer",async()=>{
  const {registerTeamMcp,registerTeamMcpOwner}=await import("../src/teammcp.js");
  const {Client}=await import("@modelcontextprotocol/sdk/client/index.js");
  const {StreamableHTTPClientTransport}=await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const team=new Hono<any>();registerTeamMcp(team);
  team.use("*",async(c,next)=>{c.set("user",owner);await next();}); registerTeamMcpOwner(team);
  const response=await team.request("/team-mcp",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({scopes:["read"]})});
  assert.equal(response.status,201);const grant=await response.json() as {secret:string;grant:{id:string}};
  const client=new Client({name:"local-test",version:"1"});
  const transport=new StreamableHTTPClientTransport(new URL("https://fixture.invalid/v1/team/mcp"),{requestInit:{headers:{authorization:"Bearer "+grant.secret}},fetch:(url,init)=>team.request(new URL(String(url)).pathname,init as RequestInit)});
  await client.connect(transport);
  try {
    const {request,complete}=heldReply();let settled=false;
    const pending=client.callTool({name:"wait_reply",arguments:{seq:request.seq,timeout_seconds:3,bot_id:bot.id}}).finally(()=>{settled=true;});
    await sleep(100);assert.equal(settled,false);
    q.run("UPDATE bots SET hidden=1 WHERE id=?",bot.id);complete();
    const refused=await pending;assert.equal(refused.isError,true);assert.ok(!JSON.stringify(refused).includes(text));
  }finally{q.run("UPDATE bots SET hidden=0 WHERE id=?",bot.id);await client.close();await team.request("/team-mcp",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({id:grant.grant.id})});}
});
test("an in-flight reply may not be redirected to a later reset conversation reusing its sequence",async()=>{
 const grant=apiKeys.create(owner,bot,"Generation",["read"]), c=authenticate("Bearer "+grant.secret,"fixture-5");
 const {request}=heldReply();const pending=waitReply(c,request.seq,3);
 bots.resetConversation(bot.id);
 const fresh=bots.byId(bot.id)!;
 while ((bots.byId(bot.id)?.nextSeq??0)<request.seq) rows.append(fresh,{kind:"message",role:"user",text:"filler"},0);
 const later=rows.append(fresh,{kind:"message",role:"user",text:"new conversation"},0);assert.equal(later.seq,request.seq);
 rows.append(fresh,{kind:"message",role:"assistant",text},0);
 await assert.rejects(pending,{code:"unauthorized"});
});
