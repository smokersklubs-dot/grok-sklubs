import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { mustRun } from "./require-env.js";

// Real HTTP route -> native database -> personal computer -> real tmux. Test account only.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(),"sklubot-terminal-api-"));
process.env.SESSION_SECRET = "terminal-api-test-secret-terminal-api";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "auto";
process.env.MAX_DESKTOPS = "1";
process.env.SHELL_ENABLED = "1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.SKLUBOT_NATIVE_TERMINAL = "1";
process.env.SKLUBOT_TERMINAL_KEEP_AWAKE = "1";
process.env.SKLUBOT_TERMINAL_LIFETIME_SECONDS = "600";
delete process.env.HOSTED_MODE;
delete process.env.SKLUBOT_SSH_PROFILES;

const { api } = await import("../src/routes.js");
const { initComputer, computerKind, screen, workspaceOf } = await import("../src/computer.js");
const { machineInfo, docker, containerName } = await import("../src/linux.js");
const { reconcileNativeTerminals }=await import("../src/native-terminal.js");
const { bots }=await import("../src/store.js");
const { runCommand, jobs }=await import("../src/jobs.js");
await initComputer();
const skip = mustRun("docker", computerKind() !== "linux" && "Docker or prebuilt desktop image unavailable");

test("owner can use two live terminals via HTTP; reload finds them and another account cannot read or type", {skip,timeout:120000}, async()=>{
  async function signup(email: string) {
    const res=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Terminal fixture",email,password:"terminal-demo-123"})});
    assert.ok(res.ok,await res.clone().text());
    const cookie=res.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  }
  const owner=await signup("terminal-owner@example.test"), foreign=await signup("terminal-foreign@example.test");
  async function call(cookie: string, method: string, url: string, value?:unknown){
    return api.request(url,{method,headers:{cookie,"content-type":"application/json"},...(value===undefined?{}:{body:JSON.stringify(value)})});
  }
  async function ok(method:string,url:string,value?:unknown){
    const res=await call(owner,method,url,value);
    assert.ok(res.ok,await res.clone().text());
    return await res.json() as {bot:{id:string};id:string;sessions:string[];output?:string;online?:boolean};
  }
  const bot=(await ok("POST","/bots",{name:"Terminal fixture"})).bot.id;
  const base="/bots/"+bot+"/terminals";
  try{
    const before=await ok("GET",base);assert.equal(before.online,false);
    assert.equal((await call(owner,"POST",base+"/launch",{launcher:"codex; touch /tmp/invalid"})).status,400);
    assert.equal((await call(foreign,"POST",base+"/launch",{launcher:"codex"})).status,404);
    const a=(await ok("POST",base)).id,b=(await ok("POST",base)).id;
    assert.notEqual(a,b);
    assert.deepEqual((await ok("GET",base)).sessions.sort(),[a,b].sort());
    assert.equal(machineInfo(bot)?.busy,1,"one retained machine allocation for both terminals");
    assert.equal((await call(foreign,"GET",base+"/"+a)).status,404);
    assert.equal((await call(foreign,"POST",base+"/"+a+"/input",{key:"Enter"})).status,404);
    await ok("POST",base+"/"+a+"/input",{text:"printf '%s%s\\n' OLLOBU_ TERMINAL_OK"});
    await ok("POST",base+"/"+a+"/input",{key:"Enter"});
    let observed="";
    for(let i=0;i<20;i++){
      observed=(await ok("GET",base+"/"+a)).output??"";
      if(observed.split(/\r?\n/).some(line=>line.trim()==="OLLOBU_TERMINAL_OK"))break;
      await delay(200);
    }
    assert.ok(observed.split(/\r?\n/).some(line=>line.trim()==="OLLOBU_TERMINAL_OK"),observed);
    assert.doesNotMatch((await ok("GET",base+"/"+b)).output??"",/OLLOBU_TERMINAL_OK/);
    await ok("DELETE",base+"/"+a);
    assert.deepEqual((await ok("GET",base)).sessions,[b]);
    // Real shell exits outside the API; no viewer/HTTP capture is required to free retention.
    const killed=await docker(["exec",containerName(bot),"tmux","-L","sklubot-owner-pty","kill-session","-t","="+b],{timeoutMs:10000});
    assert.equal(killed.code,0);
    await reconcileNativeTerminals();
    assert.equal(machineInfo(bot)?.busy,0,"watch releases an exited session without a UI");
    assert.deepEqual((await ok("GET",base)).sessions,[]);
    const agent=bots.byId(bot)!;
    const run=await runCommand(agent,workspaceOf(bot),"printf '%s\\n' OLLOBU_JOB_LOG; sleep 40",1,{background:true});
    assert.ok(run.job);
    const job=run.job.id,notified=jobs.row(job)?.notified;
    const jobBase="/bots/"+bot+"/jobs/"+job;
    assert.equal((await call(foreign,"GET",jobBase+"/output")).status,404);
    let output="";
    for(let i=0;i<20;i++){
      const res=await call(owner,"GET",jobBase+"/output");
      assert.ok(res.ok);assert.match(res.headers.get("cache-control")??"",/no-store/);
      const data=await res.json() as {available:boolean;output:string};
      if(data.available&&data.output.includes("OLLOBU_JOB_LOG")){output=data.output;break;}
      await delay(200);
    }
    assert.match(output,/OLLOBU_JOB_LOG/);
    assert.equal(jobs.row(job)?.notified,notified,"owner observation is not agent acknowledgement");
    await ok("POST",jobBase+"/stop");
    assert.equal(jobs.byId(job)?.status,"stopped");
  }finally{await screen.reset(bot);}
});
