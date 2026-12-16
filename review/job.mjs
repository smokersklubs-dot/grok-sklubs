import {readFileSync,existsSync,mkdirSync,lstatSync,unlinkSync,openSync,closeSync,constants} from "node:fs";
import {createHash} from "node:crypto";
import {networkInterfaces} from "node:os";
import {basename} from "node:path";
import {strict as assert} from "node:assert";
import {snapshot,keep,durable} from "./snapshot.mjs";
import {verify} from "./verify.mjs";
process.umask(0o077);
let step="mounts";
let locked=false;
const phase=s=>{step=s;console.log("PREPROD-V50 phase="+s)};
try{
  const mounts=readFileSync("/proc/self/mountinfo","utf8").trim().split("\n").map(l=>l.split(" "));
  const mount=(p,m)=>{
    const entries=mounts.filter(a=>a[4]===p);
    assert.equal(entries.length,1);
    const a=entries[0];
    assert(a[5].split(",").includes(m));
    assert(!mounts.some(b=>b[4].startsWith(p+"/")));
    return a[3];
  };
  const src=mount("/history","ro"),dst=mount("/vault","rw");
  assert.notEqual(src,dst);
  mount("/","ro");
  assert(!existsSync("/var/run/docker.sock"));
  assert((readFileSync("/proc/self/status","utf8").match(/^CapEff:\s+([0-9a-f]+)/m)?.[1]||"").match(/^0+$/));
  assert(Object.keys(networkInterfaces()).every(n=>n==="lo"));
  phase("source-identity");
  const sourceName=process.env.SOURCE_VOLUME||"";
  assert.equal(createHash("sha256").update(sourceName).digest("hex"),"4043f11342d339b4ad6fa49174470017fc3110144b2880bbc1e18e36742466a5");
  assert(src.split("/").includes(sourceName));
  const vault="/vault/recette-v50";
  if(!existsSync(vault))mkdirSync(vault,{mode:0o700});
  const st=lstatSync(vault);
  assert(st.isDirectory() && st.uid===process.getuid() && !(st.mode&0o077));
  assert(!existsSync(vault+"/SUCCESS.json"));
  closeSync(openSync(vault+"/RUN.lock",constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600));
  locked=true;
  phase("cold-snapshot");
  const snap=snapshot("/history",vault);
  console.log("PREPROD-V50 BACKUP OK mount=read-only network=none sha256=verified archive=recette-v50/archive");
  const trial=verify(snap,vault,phase);
  snap.recheck();
  const id=basename(trial.dir);
  assert(/^trial-[a-zA-Z0-9]+$/.test(id));
  keep(vault+"/SUCCESS.json",{at:new Date().toISOString(),trial:id,installed:false});
  durable(vault);
  console.log("PREPROD-V50 PASS v50_to_v51 method="+trial.method+" trial="+id+" integrity=ok foreign_keys=ok rows=unchanged holds=ok native=noop source=unchanged archive=verified installed=no");
}catch{
  console.error("PREPROD-V50 STOP phase="+step+" installed=no");
  process.exitCode=1;
}
finally{if(locked)unlinkSync("/vault/recette-v50/RUN.lock")}
