import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createServer } from "node:http";
import { streamCompletion } from "../src/contabo-chat-stream.js";
import { workflowChantierProposal } from "../src/workflow-chantier-proposal.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";

const model = "qwen4-35b-a3b";
const token = "synthetic-workflow-token-not-a-real-credential";
const piece = (data: unknown) => "data: " + JSON.stringify(data) + "\n\n";
const choice = (m: string | undefined, text: string, finish: string | null = null) => ({
  ...(m === undefined ? {} : { model: m }), choices: [{index: 0, delta: {content: text}, finish_reason: finish}]
});
const usage = { prompt_tokens: 11, completion_tokens: 2, total_tokens: 13 };
const receipt = () => ({ model, choices: [], usage });
const done = "data: [DONE]\n\n";

async function streamFixture(body: string, t: TestContext) {
  const calls: unknown[] = [];
  const server = createServer(async (req, res) => {
    let payload = "";
    for await (const chunk of req) payload += String(chunk);
    calls.push(JSON.parse(payload));
    assert.equal(req.headers.authorization, "Bearer " + token);
    res.writeHead(200, {"content-type":"text/event-stream"});
    res.end(body);
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); }));
  const addr = server.address() as {port: number};
  const events: unknown[] = [];
  const run = () => streamCompletion({port:addr.port,token,timeoutMs:1000,host:"127.0.0.1"}, [{role:"user",content:"fixture"}],
    {model,thinking:false,maxTokens:20,requireExactReceipt:true}, e=>events.push(e), new AbortController().signal);
  return {calls,events,run};
}

test("exact streamed receipt reports model and actual usage only after complete terminal proof",async t=>{
  const g=await streamFixture(piece(choice(model,"Hello"))+piece(choice(model," world","stop"))+piece(receipt())+done,t);
  const x=await g.run();
  assert.equal(x.answer,"Hello world");
  assert.deepEqual(x.exactReceipt,{model,promptTokens:11,completionTokens:2,totalTokens:13});
  assert.equal(g.calls.length,1);
  assert.deepEqual((g.calls[0] as Record<string,unknown>).stream_options,{include_usage:true});
  assert.deepEqual(g.events,[{type:"answer",text:"Hello world"}]);
});
for(const [name,body] of Object.entries({
  mismatch:piece(choice("different","bad","stop"))+piece(receipt())+done,
  missingModel:piece(choice(undefined,"bad","stop"))+piece(receipt())+done,
  missingUsage:piece(choice(model,"bad","stop"))+done,
  incomplete:piece(choice(model,"bad","stop"))+piece(receipt()),
  truncated:piece(choice(model,"bad","length"))+piece(receipt())+done,
  mismatchLater:piece(choice(model,"early"))+piece(choice("different","bad","stop"))+piece(receipt())+done,
  wrongTotal:piece(choice(model,"bad","stop"))+piece({...receipt(),usage:{...usage,total_tokens:12}})+done,
  afterDone:piece(choice(model,"bad","stop"))+piece(receipt())+done+piece(choice(model,"extra","stop")),
}))test("exact receipt refuses "+name+" without exposing partial output or retry",async t=>{
  const g=await streamFixture(body,t);
  await assert.rejects(g.run(),/gateway_response_invalid/);
  assert.equal(g.calls.length,1);
  assert.deepEqual(g.events,[]);
});

for(const kind of ["llm","image_generate","video_generate"])test("dedicated "+kind+" cannot become generic agent instruction",()=>{
  const draft:WorkflowDraft={id:"wf",ownerId:"owner",version:1,status:"draft",nodes:[
    {id:"start",kind:"trigger",label:"Start"},{id:"agent",kind:"agent",label:"Agent",agentId:"a"},
    {id:"ai",kind:"action",label:"Test",config:{operation:{kind,model:"unverified"}}}
  ],edges:[{id:"one",source:"start",target:"agent"},{id:"two",source:"agent",target:"ai"}]};
  assert.throws(()=>workflowChantierProposal(draft,"owner",()=>true),/non raccordé/);
  assert.throws(()=>workflowChantierProposal(draft,"other",()=>true));
});
