import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-computer-lab-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.DEFAULT_MODEL = "demo:demo";
process.env.MAX_DESKTOPS = "2";
// A real bot computer (Docker and the desktop image). Without Docker the file is skipped, with its reason; on the CI
// (SKLUBOT_REQUIRE_DOCKER=1) a missing Docker fails it instead (require-env.ts).
const { docker: dockerCli } = await import("../src/linux.js");
const dockerUp = (await dockerCli(["info"], { timeoutMs: 8000 }).catch(() => ({ code: 1 }))).code === 0;
if (!dockerUp) test("bench-computer-browser-lab: on a real bot computer (needs Docker)", { skip: mustRun("docker", "Docker is not running") }, () => {});
else {
  const { initComputer, screen, workspaceOf } = await import("../src/computer.js");
  const { docker, containerName, linuxScreen } = await import("../src/linux.js");
  const { builtinTools } = await import("../src/agent/tools.js");
  const { users, bots } = await import("../src/store.js");
  const { q } = await import("../src/db.js");

  await initComputer();
  const owner = users.create("computer-lab@example.test", "Synthetic operator", "x", "en");
  const bot = bots.create(owner.id, { name: "Browser qualification", autonomy: "balanced" });
  after(async () => { await linuxScreen.destroy(bot.id); });
  const fixture = '<!doctype html><title>Lab draft</title><label>Reference <input id="ref"></label><label>Priority <select id="priority"><option>Normal</option><option>High</option></select></label><button type="button" onclick="document.title=document.getElementById(&quot;ref&quot;).value+&quot; / &quot;+document.getElementById(&quot;priority&quot;).value">Preview draft</button>';
  const ctx = () => ({bot:bots.byId(bot.id)!,user:owner,depth:0,signal:new AbortController().signal});
  const call = async (name:string,input:Record<string,unknown>) => {
    const tool = builtinTools().find(t=>t.spec.name===name);
    assert.ok(tool,name);
    const out = await tool.run(input,ctx());
    assert.ok(!out.isError, name+": "+String(out.content));
    return String(out.content);
  };
  const ref = (snapshot:string,name:string) => {
    const m = new RegExp('\\[([0-9a-f]{4}\\.\\d+)\\] \\w+ "'+name+'"').exec(snapshot);
    assert.ok(m,"Missing element "+name); return m[1];
  };
  test("synthetic browser workflow: observe, edit, select, preview and independently verify", {timeout:120_000}, async()=>{
    const before=q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c;
    writeFileSync(join(workspaceOf(bot.id),"draft.html"),fixture);
    await screen.wake(bot.id,owner.id);
    const n=containerName(bot.id);
    const launched=await docker(["exec","-d","-w","/root/files",n,"python3","-m","http.server","8077","--bind","127.0.0.1"]);
    assert.equal(launched.code,0);
    let opened=false;
    for(let i=0;i<20;i++){
      try { await call("browser_open",{url:"http://127.0.0.1:8077/draft.html"});
        if((await screen.read(bot.id,owner.id)).title==="Lab draft"){opened=true;break;}
      } catch { /* local fixture startup */ }
      await new Promise(r=>setTimeout(r,500));
    }
    assert.ok(opened,"local fixture did not open");
    let s=await call("element_snapshot",{});
    await call("element_type",{ref:ref(s,"Reference"),text:"SYN-482",clear:true});
    s=await call("element_snapshot",{});
    await call("element_select",{ref:ref(s,"Priority"),option:"High"});
    s=await call("element_snapshot",{});
    await call("element_click",{ref:ref(s,"Preview draft")});
    assert.equal((await screen.read(bot.id,owner.id)).title,"SYN-482 / High");
    assert.equal(q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c,before);
    console.log(JSON.stringify({mode:"native-tools-scripted-controller",mission:"local-draft-preview",passed:true,modelCalls:0}));
  });
}
