import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
export function client(base, token, fetcher = fetch) {
  const root = new URL(base);
  if (root.username || root.password || root.search || root.hash ||
      (root.protocol !== "https:" && !(root.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(root.hostname)))) throw Error("HTTPS or loopback HTTP required");
  if (!/^sk_bot_[A-Za-z0-9_-]+$/.test(token ?? "")) throw Error("Set SKLUBOT_BOT_KEY to a scoped bot key");
  const prefix = root.pathname.replace(/\/+$/, "");
  if (prefix !== "" && prefix !== "/api/v1") throw Error("Use server origin or /api/v1");
  async function request(path, body, key, timeout = 15000) {
    const headers = {authorization: "Bearer " + token, accept: "application/json"};
    if (body !== undefined) { headers["content-type"] = "application/json"; if (key) headers["idempotency-key"] = key; }
    const response = await fetcher(new URL("/api/v1/bot" + path, root), {method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body), redirect:"error", signal:AbortSignal.timeout(timeout)});
    const data = await response.json();
    if (!response.ok) throw Error("SKLUBOT HTTP " + response.status + " (" + (typeof data.code === "string" && /^[a-z_]+$/.test(data.code) ? data.code : "error") + ")");
    return data;
  }
  const seq = value => {const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw Error("Invalid message sequence"); return n;};
  const keyCheck = key => {if (typeof key !== "string" || !/^[!-~]{1,128}$/.test(key)) throw Error("An idempotency key is required"); return key;};
  return {
    status: () => request(""),
    send: (text,key) => {if (typeof text !== "string" || !text.trim() || text.length > 20000) throw Error("Invalid message"); return request("/messages",{text},keyCheck(key));},
    task: (objective,key) => {if (typeof objective !== "string" || !objective.trim() || objective.length > 20000) throw Error("Invalid objective"); return request("/tasks",{objective},keyCheck(key));},
    wait: (id, seconds=30) => {if (!Number.isInteger(seconds)||seconds<0||seconds>120) throw Error("Invalid wait"); return request("/messages/"+seq(id)+"/wait?timeout="+seconds,undefined,undefined,(seconds+15)*1000);},
  };
}
export async function runJob(api, text, key, {deadlineMs=300000, clock=Date.now, sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
  const started=clock(); const receipt=await api.send(text,key);
  if(!Number.isSafeInteger(receipt.seq)||receipt.seq<1) throw Error("Invalid send receipt");
  while(clock()-started<deadlineMs){
    const remaining=deadlineMs-(clock()-started);
    const result=await api.wait(receipt.seq,Math.min(30,Math.max(0,Math.floor(remaining/1000))));
    if(result.status!=="working") return {...result,seq:receipt.seq};
    if(clock()-started<deadlineMs) await sleep(Math.min(1000,Math.max(0,deadlineMs-(clock()-started))));
  }
  return {status:"timeout",seq:receipt.seq};
}
export function exitCode(status){return status==="done"?0:status==="needs_approval"?3:status==="working"||status==="timeout"?4:1;}
async function main(){
  const [cmd,...args]=process.argv.slice(2);
  if (!["status","send","task","wait","run"].includes(cmd)) throw Error("Usage: status | send <idempotency-key> <text> | task <idempotency-key> <objective> | wait <seq> | run <idempotency-key> <text>");
  const api=client(process.env.SKLUBOT_URL ?? "",process.env.SKLUBOT_BOT_KEY);
  let result;
  if(cmd==="status") result=await api.status();
  else if(cmd==="wait") result=await api.wait(args[0]);
  else if(cmd==="send") result=await api.send(args.slice(1).join(" "),args[0]);
  else if(cmd==="task") result=await api.task(args.slice(1).join(" "),args[0]);
  else result=await runJob(api,args.slice(1).join(" "),args[0]);
  console.log(JSON.stringify(result));
  if(cmd==="run"||cmd==="wait") process.exitCode=exitCode(result.status);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{console.error(e instanceof Error?e.message:"Request failed");process.exitCode=1;});
