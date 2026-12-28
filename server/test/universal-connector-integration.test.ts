import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { after,test } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// Only local fixture traffic; no provider credentials, model or production database.
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"sklubot-universal-integration-"));
process.env.SESSION_SECRET="universal-fixture-session-secret-only";
process.env.NO_SCHEDULER="1";
process.env.ALLOW_PRIVATE_FETCH="1";
process.env.COMPUTER="browser";
for(const k of ["HOSTED_MODE","DATA_KEYS","DATA_KEY"])delete process.env[k];
const { users,bots }=await import("../src/store.js");
const { seal }=await import("../src/auth.js");
const { apiTools,apiConnectors,approveConnector }=await import("../src/apiconnectors.js");
const { connectors }=await import("../src/connectors.js");
const { httpReadSchema,bindUniversalRead }=await import("../src/universal-read-binding.js");
const { capabilityProjection }=await import("../src/universal-capabilities.js");
const owner=users.create("uc-owner@example.test","Owner","x","en");
const bot=bots.create(owner.id,{name:"UC fixture"});
const token="fixture-token-no-real-secret";
let reads=0,mcpCalls=0;
const server=createServer(async(req,res)=>{
 if(req.url==="/v1/items/A_42"&&req.method==="GET"){
  reads++;
  if(req.headers.authorization!=="Bearer "+token){res.writeHead(401).end();return;}
  res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({id:"A_42",count:7}));return;
 }
 if(req.url==="/mcp"){
  try{
   const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
   const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined;
   const mcp=new McpServer({name:"uc-fixture",version:"1.0.0"});
   mcp.registerTool("list_items",{description:"Fixture read",inputSchema:{},outputSchema:{count:z.number()},annotations:{readOnlyHint:true}},async()=>{
    mcpCalls++;return {content:[{type:"text",text:"items"}],structuredContent:{count:7}};
   });
   const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
   res.on("close",()=>{void transport.close();void mcp.close();});
   await mcp.connect(transport);await transport.handleRequest(req,res,body);
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
  return;
 }
 res.writeHead(404).end();
});
await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
after(async()=>{await connectors.closeAll();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});

test("UC04 integration: approved template executes real local HTTP and refuses a changed binding",async()=>{
 const pending=apiConnectors.create(owner.id,bot.id,{name:"Fixture HTTP",baseUrl:origin+"/v1",host:"127.0.0.1",secret:"fixture-key",endpoints:[{method:"GET",path:"/items/{id}",description:"Fixture read"}]});
 assert.equal(approveConnector(owner.id,pending,seal(token)).ok,true);
 const conn=apiConnectors.owned(owner.id,pending.id)!;
 const schema=httpReadSchema(conn,"/items/{id}")!;
 const source={adapter:"http" as const,connectionId:conn.id,connectionName:conn.name,connectionState:"approved-not-tested",operation:"GET /items/{id}",schema,effect:"read-declared" as const};
 const cap=capabilityProjection([source])[0]!;
 const get=apiTools.find(t=>t.spec.name==="api_get")!;
 const binding=bindUniversalRead([source],cap.id,cap.schemaHash!,{id:"A_42"},{builtin:new Map([["api_get",get]]),remote:new Map(),tools:[get.spec]});
 const ctx={bot,user:owner,depth:0,signal:new AbortController().signal};
 const out=await get.run(binding.input,ctx);
 assert.equal(out.isError,false,String(out.content));
 assert.deepEqual(JSON.parse(JSON.stringify(out.structured?.value)),{id:"A_42",count:7});
 assert.equal(reads,1);
 const refused=await get.run({...binding.input,path:"/items/other"},ctx);
 assert.equal(refused.isError,true);assert.equal(reads,1);
 const stranger=users.create("uc-other@example.test","Other","x","en");
 const foreign=await get.run(binding.input,{...ctx,user:stranger,bot:bots.create(stranger.id,{name:"Other"})});
 assert.equal(foreign.isError,true);assert.equal(reads,1);
});

test("UC04 integration: native MCP transport preserves structured data from a real local MCP server",async()=>{
 const app=await connectors.add(owner.id,"Fixture MCP",origin+"/mcp");
 assert.equal(app.status,"ready",String(app.error));
 const out=await connectors.call(app.id,"list_items",{},bot.id);
 assert.equal(out.isError,false,out.text);
 assert.deepEqual(JSON.parse(JSON.stringify(out.structured?.value)),{count:7});
 assert.equal(out.structured?.trust,"external-untrusted");
 assert.equal(mcpCalls,1);
});

test("a foreign bot cannot discover or call an owner's all-bots MCP connector even when given its ID", async () => {
 const app=await connectors.add(owner.id,"Private fixture",origin+"/mcp");
 const other=users.create("uc-stranger@example.test","Other","x","en");
 const foreign=bots.create(other.id,{name:"Foreign bot"});
 assert.deepEqual(connectors.capabilitySnapshot(other.id,foreign.id),[]);
 assert.deepEqual(connectors.capabilitySnapshot(owner.id,foreign.id),[]);
});

test("a foreign bot cannot directly dispatch an owner's MCP connector even if it knows the connector ID", async () => {
 const app=await connectors.add(owner.id,"Private dispatch fixture",origin+"/mcp");
 const other=users.create("uc-stranger2@example.test","Other","x","en");
 const foreign=bots.create(other.id,{name:"Foreign bot"});
 const before=mcpCalls;
 await assert.rejects(connectors.call(app.id,"list_items",{},foreign.id),/may not use this app/);
 assert.equal(mcpCalls,before);
 assert.equal((await connectors.call(app.id,"list_items",{},bot.id)).isError,false);
 assert.equal(mcpCalls,before+1);
});
