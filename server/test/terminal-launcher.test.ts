import assert from "node:assert/strict";
import { test } from "node:test";
import { terminalLauncher,launcherBinary,launcherProbe,terminalArgs } from "../src/competitor/terminal-protocol.js";
const id="pty-"+"a".repeat(32);
test("three fixed coding CLI choices without command interpolation",()=>{
  for(const [launcher,binary] of [["claude-code","claude"],["codex","codex"],["opencode","opencode"]] as const){
    assert.equal(terminalLauncher({launcher}),launcher);
    assert.equal(launcherBinary(launcher),binary);
    assert.deepEqual(launcherProbe(launcher),["sh","-c",'command -v "$1" >/dev/null 2>&1',"sh",binary]);
    const args=terminalArgs("create",id,"",undefined,600,launcher);
    assert.ok(args.includes("/root/files"));
    assert.match(args.at(-1)!,new RegExp("timeout --foreground -k 5s 600s"));
    assert.ok(args.at(-1)!.endsWith("'"+binary+"; exec bash --noprofile --norc -i'"));
  }
});
test("rejects arbitrary executable, injected arguments, inherited names and extra data",()=>{
  for(const val of [null,undefined,"codex",["codex"],{launcher:"codex; id"},{launcher:"codex --dangerously-bypass-approvals-and-sandbox"},{launcher:"constructor"},{launcher:"__proto__"},{launcher:"codex",args:["id"]}]){
    assert.equal(terminalLauncher(val),null);
  }
  assert.throws(()=>launcherBinary("constructor" as never),/Invalid terminal launcher/);
});
