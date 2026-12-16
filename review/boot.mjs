import * as fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {once} from "node:events";
import {join} from "node:path";
import {networkInterfaces} from "node:os";
import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";
import assert from "node:assert/strict";
import {digest,names} from "./snapshot.mjs";

process.umask(0o077);
const origin="http://127.0.0.1:3000", root="/vault/recette-v50", file="/data/sklubot.db";
let phase="isolation",child;
const read=p=>{assert(fs.lstatSync(p).isFile());return JSON.parse(fs.readFileSync(p,"utf8"))};
function checkSqlite() {
  const d=new DatabaseSync(file,{readOnly:true});
  try {
    d.exec("PRAGMA trusted_schema=OFF");
    assert.equal(d.prepare("PRAGMA user_version").get().user_version,51);
    assert.equal(d.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert(!d.prepare("PRAGMA foreign_key_check").get());
  } finally {d.close()}
}
async function stop() {
  if(!child || child.exitCode!==null || child.signalCode!==null)return;
  const exited=once(child,"exit");
  child.kill("SIGTERM");
  const force=setTimeout(()=>child.kill("SIGKILL"),6000);
  try{await exited}finally{clearTimeout(force)}
}
try{
  const mounts=fs.readFileSync("/proc/self/mountinfo","utf8").trim().split("\n").map(l=>l.split(" "));
  const volume=mounts.filter(a=>a[4]==="/vault");
  assert.equal(volume.length,1);
  assert(volume[0][5].split(",").includes("ro"));
  assert(volume[0][3].split("/").includes("sklubot_preprod_v50_archive_20261216"));
  assert(!mounts.some(a=>a[4].startsWith("/vault/")||a[3].includes("_sklubot-preprod-data")));
  assert(!fs.existsSync("/history")&&!fs.existsSync("/var/run/docker.sock"));
  assert(Object.keys(networkInterfaces()).every(n=>n==="lo"));
  for(const d of ["/data","/tmp"])assert.equal(fs.statfsSync(d).type,0x01021994);
  assert.equal(fs.readdirSync("/data").length,0);
  phase="archive";
  const meta=read(join(root,"SUCCESS.json"));
  assert(meta.installed===false && /^trial-[a-zA-Z0-9]+$/.test(meta.trial));
  const folder=join(root,meta.trial);
  assert(fs.lstatSync(folder).isDirectory());
  const proof=read(join(folder,"verified.json"));
  assert(proof.version===51 && ["extended","strict"].includes(proof.method));
  for (const k of ["integrity","foreignKeys","unchangedRows","holds","nativeMigrationNoop"])assert.equal(proof[k],true);
  const extended=proof.method==="extended";
  const clone=join(folder,extended?"review.native-v51-copy.sqlite":"review.preprod-v51-candidate.sqlite");
  const before=join(folder,extended?"review.quota-v50-copy.sqlite":"review.preprod-v50-copy.sqlite");
  const archive=join(root,"archive"),sums=read(join(archive,"SHA256.json")).files;
  assert(sums["sklubot.db"]);
  function unchanged(){
    for(const [name,sha] of Object.entries(sums)){assert(names.includes(name));assert.equal(digest(join(archive,name)),sha)}
    assert.equal(digest(before),proof.inputSha256);
    assert.equal(digest(clone),proof.outputSha256);
  }
  unchanged();
  console.log("V51 BOOT verified archive=ok original=unmounted backup=read-only network=none trial="+meta.trial+" prior-method="+proof.method);
  phase="ram-copy";
  fs.copyFileSync(clone,file,fs.constants.COPYFILE_EXCL);
  fs.chmodSync(file,0o600);
  assert.equal(digest(file),proof.outputSha256);
  checkSqlite();
  phase="startup";
  child=spawn(process.execPath,["server/dist/index.js"],{
    env:{...process.env,PUBLIC_URL:origin,SESSION_SECRET:randomBytes(32).toString("hex"),
      SETUP_CODE:randomBytes(16).toString("hex"),OPEN_SIGNUP:"0",NO_SCHEDULER:"1",MAX_DESKTOPS:"0",
      COMPUTER:"browser",FREELLMAPI_ENABLED:"0",VOICE_LOCAL:"0",VOICE_KOKORO:"0"},stdio:"ignore"});
  let ok=0;
  for(let i=0;i<150 && ok<2;i++){
    assert.equal(child.exitCode,null);assert.equal(child.signalCode,null);
    try{
      const r=await fetch(origin+"/api/health",{redirect:"error",signal:AbortSignal.timeout(2200)});
      const info=await r.json();
      if(r.status===200 && info.ok===true && info.status==="ok")ok++;
      else ok=0;
    } catch {ok=0}
    await wait(ok?1100:400);
  }
  assert.equal(ok,2);
  phase="web";
  const page=await fetch(origin+"/",{redirect:"error",signal:AbortSignal.timeout(4000)});
  assert.equal(page.status,200);assert.match(page.headers.get("content-type")||"",/text\/html/);
  const html=await page.text();assert(html.includes("<script") && html.includes("</html>"));
  phase="shutdown";
  await stop();
  phase="recheck";
  checkSqlite();unchanged();
  console.log("V51 BOOT PASS health=200 twice web=200 version=51 integrity=ok foreign_keys=ok archive=unchanged candidate=unchanged ram=only installed=no");
} catch {
  console.error("V51 BOOT STOP phase="+phase+" installed=no");
  process.exitCode=1;
} finally {await stop()}
