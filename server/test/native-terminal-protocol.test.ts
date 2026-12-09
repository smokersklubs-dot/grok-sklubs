import test from "node:test";
import assert from "node:assert/strict";
import { terminalId, validTerminalId, terminalInput, terminalArgs, bufferArgs, terminalSessions, cleanTerminalOutput, TERMINAL_LIMIT, terminalPolicy } from "../src/competitor/terminal-protocol.js";

test("terminal ids are opaque, unique and reject option/target injection", () => {
  const id = terminalId();
  assert.ok(validTerminalId(id));
  assert.notEqual(id, terminalId());
  for (const bad of ["-a", "foo:0.0", "../pty", id+";"]) {
    assert.equal(validTerminalId(bad), false);
    assert.throws(() => terminalArgs("close", bad));
  }
  assert.equal(TERMINAL_LIMIT, 4);
});
test("input accepts literal bounded text or explicitly allowed keys, never implicit enter", () => {
  assert.deepEqual(terminalInput({text:"echo hello; date"}), {text:"echo hello; date"});
  assert.deepEqual(terminalInput({key:"C-c"}), {key:"C-c"});
  for(const bad of [{text:"ls\nwhoami"},{text:"\x1b[2J"},{text:"😀".repeat(1025)},{key:"-R"},{text:"ls",key:"Enter"},null]) assert.equal(terminalInput(bad),null);
  assert.throws(() => terminalArgs("key", terminalId(), "-R"));
});
test("fixed tmux namespace and lifetime; literal input uses stdin buffer not command arguments", () => {
  const id = terminalId(), buffer = "buf-" + id.slice(4);
  const create = terminalArgs("create",id);
  assert.deepEqual(create.slice(0,5), ["tmux","-L","sklubot-owner-pty","-f","/dev/null"]);
  assert.ok(create.includes("/root/files"));
  assert.match(create.at(-1)!, /3600s/);
  assert.equal(bufferArgs("load",id,buffer).at(-1),"-");
  assert.ok(bufferArgs("paste",id,buffer).includes("-d"));
  assert.throws(() => bufferArgs("load",id,"-b"));
});
test("session discovery excludes other names and terminal output stays bounded", () => {
  const id=terminalId();
  assert.deepEqual(terminalSessions("main\n"+id+"\n"+id+"\n"),[id]);
  assert.equal(cleanTerminalOutput("a\x00b\x1bc\n"),"abc\n");
  assert.equal(cleanTerminalOutput("x".repeat(50_000)).length,48_000);
});

test("operator terminal policy stays bounded and defaults remain unchanged", () => {
  assert.deepEqual(terminalPolicy({}), {limit:4,lifetimeSeconds:3600});
  assert.deepEqual(terminalPolicy({SKLUBOT_TERMINAL_LIMIT:"8",SKLUBOT_TERMINAL_LIFETIME_SECONDS:"43200"}), {limit:8,lifetimeSeconds:43200});
  for(const raw of ["0","-1","17","Infinity","4;echo x","1.5"]) assert.equal(terminalPolicy({SKLUBOT_TERMINAL_LIMIT:raw}).limit,4);
  for(const raw of ["0","59","86401","NaN","3600;echo x"]) assert.equal(terminalPolicy({SKLUBOT_TERMINAL_LIFETIME_SECONDS:raw}).lifetimeSeconds,3600);
  assert.match(terminalArgs("create",terminalId(),"",undefined,43200).at(-1)!, /43200s/);
  assert.throws(()=>terminalArgs("create",terminalId(),"",undefined,86401));
  assert.throws(()=>terminalArgs("create",terminalId(),"",undefined,NaN));
  const profile={id:"test",userId:"u",botId:"b",host:"192.0.2.1",port:22,username:"operator"};
  assert.match(terminalArgs("create",terminalId(),"",profile,43200).at(-1)!, /43200s ssh/);
});
