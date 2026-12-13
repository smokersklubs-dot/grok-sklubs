import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-competitor-acp-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { acpPrompt } = await import("../src/remoteagents.js");

function fake(onWrite: (m: any, reply: (m: object) => void) => void) {
  let listener: (line: string) => void = () => {};
  let closed = false;
  return {
    io: {
      write(line: string) { onWrite(JSON.parse(line), m => queueMicrotask(() => listener(JSON.stringify(m)))); },
      onLine(fn: (line: string) => void) { listener = fn; },
      close() { closed = true; },
    },
    closed: () => closed,
  };
}
test("ACP abort rejects promptly even while initialize is pending", async () => {
  const controller = new AbortController();
  const f = fake(() => controller.abort());
  await assert.rejects(acpPrompt(f.io, "mission", false, controller.signal, 30_000), /interrupted/);
  assert.equal(f.closed(), true);
});
test("ACP does not send anything when signal was already aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  let writes = 0;
  const f = fake(() => { writes++; });
  await assert.rejects(acpPrompt(f.io, "mission", false, controller.signal), /interrupted/);
  assert.equal(writes, 0);
  assert.equal(f.closed(), true);
});
test("ACP ignores foreign session updates and denies their permission requests", async () => {
  const replies: any[] = [];
  const f = fake((m, reply) => {
    const respond = (result: object) => reply({ jsonrpc:"2.0",id:m.id,result });
    if(m.method==="initialize") respond({ protocolVersion:1 });
    else if(m.method==="session/new") respond({sessionId:"own"});
    else if(m.method==="session/prompt") {
      for (const [sessionId,text] of [["foreign","private"],["own","valid"]]) {
        reply({jsonrpc:"2.0",method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text}}}});
        reply({jsonrpc:"2.0",id:sessionId,method:"session/request_permission",params:{sessionId,options:[{kind:"allow_once",optionId:"yes"}]}});
      }
      respond({stopReason:"end_turn"});
    } else if(m.result) replies.push(m);
  });
  const result = await acpPrompt(f.io,"mission",true);
  assert.equal(result.text,"valid");
  assert.deepEqual(replies.map(m=>[m.id,m.result.outcome.outcome]),[["foreign","cancelled"],["own","selected"]]);
  assert.equal(f.closed(),true);
});
test("ACP bounds accumulated response text", async () => {
  const f = fake((m, reply) => {
    const respond = (result: object) => reply({jsonrpc:"2.0",id:m.id,result});
    if (m.method==="initialize") respond({protocolVersion:1});
    else if (m.method==="session/new") respond({sessionId:"own"});
    else if (m.method==="session/prompt") {
      for(let i=0;i<5;i++) reply({jsonrpc:"2.0",method:"session/update",params:{sessionId:"own",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:"x".repeat(20_000)}}}});
      respond({stopReason:"end_turn"});
    }
  });
  const result=await acpPrompt(f.io,"mission",false);
  assert.ok(result.text.length<=40_000);
  assert.match(result.text,/\[output truncated\]$/);
});
