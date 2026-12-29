import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createDockerProxy, policyFromEnv } from "../src/dockerproxy.js";

// A fake daemon only: names and labels represent two installations on one host. Never access a real Docker socket.
const dir = mkdtempSync(join(tmpdir(), "ollobu-proxy-ns-"));
const socketPath = process.platform === "win32" ? `\\\\.\\pipe\\ollobu-ns-${process.pid}` : join(dir, "daemon.sock");
const own = { Id: "own", Name: "/ollobu-preprod-bot_a", Config: { Labels: { sklubot: "desktop", "sklubot.install": "ollobu-preprod" } }, Mounts: [] };
const other = { Id: "other", Name: "/ollobu-prod-bot_a", Config: { Labels: { sklubot: "desktop", "sklubot.install": "ollobu-prod" } }, Mounts: [] };
const legacy = { Id: "legacy", Name: "/sklubot-bot_a", Config: { Labels: { sklubot: "desktop" } }, Mounts: [] };
const wrongName = { Id: "wrong", Name: "/sklubot-bot_b", Config: { Labels: { sklubot: "desktop", "sklubot.install": "ollobu-preprod" } }, Mounts: [] };
const fixtures = [own, other, legacy, wrongName];
const seen: string[] = [];
const daemon = http.createServer((req,res) => {
  seen.push(`${req.method} ${req.url!}`);
  req.resume(); req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/containers/json")) return res.end(JSON.stringify(fixtures.map(x=>({Id:x.Id,Names:[x.Name],Labels:x.Config.Labels,Mounts:x.Mounts}))));
    const m=/^\/containers\/(\w+)\/json$/.exec(req.url ?? "");
    if(m){const f=fixtures.find(x=>x.Id===m[1]);res.statusCode=f?200:404;return res.end(JSON.stringify(f??{}));}
    res.statusCode=req.method==="POST"?201:200; res.end("{}");
  });
});
await new Promise<void>((resolve,reject) => { daemon.once("error",reject);daemon.listen(socketPath,resolve); });
const policy=policyFromEnv({ COMPUTER_NAMESPACE:"ollobu-preprod",PROXY_NETWORKS:"ollobu-preprod-bots",PROXY_DATA_VOLUME:"ollobu_preprod_candidate_data",DESKTOP_IMAGE:"sklubot-desktop" });
const proxy=createDockerProxy({socketPath,policy,log:()=>{}});
await new Promise<void>((resolve,reject)=>{proxy.once("error",reject);proxy.listen(0,"127.0.0.1",resolve);});
const address=proxy.address();assert.ok(address&&typeof address!=="string");const base=`http://127.0.0.1:${address.port}`;
after(()=>{proxy.closeAllConnections();proxy.close();daemon.closeAllConnections();daemon.close();});
const request=(method:string,path:string,body?:object)=>fetch(base+path,{method,headers:body?{"content-type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});

test("dedicated proxy forwards no foreign mutations and only lists its own scoped containers",async()=>{
  const listed=await request("GET","/containers/json?all=1");assert.equal(listed.status,200);assert.deepEqual((await listed.json()).map((x:{Id:string})=>x.Id),["own"]);
  for(const id of ["other","legacy","wrong"]){assert.equal((await request("POST",`/containers/${id}/stop`)).status,404);assert.ok(!seen.some(x=>x===`POST /containers/${id}/stop`));}
  assert.equal((await request("POST","/containers/own/stop")).status,201);assert.ok(seen.includes("POST /containers/own/stop"));
  const n=seen.length;
  for(const v of ["sklubot-home-bot_a","ollobu-prod-home-bot_a","sklubot_data"]){assert.ok([403,404].includes((await request("GET","/volumes/"+v)).status));assert.equal((await request("DELETE","/volumes/"+v)).status,403);}
  assert.equal(seen.length,n,"foreign volume operations never reach the daemon");
  const body={Image:"sklubot-desktop",Labels:{sklubot:"desktop","sklubot.install":"ollobu-preprod"},HostConfig:{CapDrop:["ALL"],SecurityOpt:["no-new-privileges"],NetworkMode:"ollobu-preprod-bots",Memory:2147483648,MemorySwap:2147483648,NanoCpus:2000000000,PidsLimit:2048,ShmSize:1073741824,Binds:["sklubot-home-bot_a:/root"]}};
  assert.equal((await request("POST","/containers/create?name=ollobu-preprod-bot_a",body)).status,403);assert.equal(seen.length,n);
  body.HostConfig.Binds=["ollobu-preprod-home-bot_a:/root"];
  assert.equal((await request("POST","/containers/create?name=ollobu-preprod-bot_a",body)).status,201);
  assert.ok(seen.includes("POST /containers/create?name=ollobu-preprod-bot_a"));
});
