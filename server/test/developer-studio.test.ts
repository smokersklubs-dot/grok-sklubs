import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";

// Developer Studio (docs/cleanroom/16-bolt-developer-studio.md DV08, DV10): the owner's status of the studio's tools,
// with the reason of anything off, and one library folder exported as a ZIP. Fictitious data only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-devstudio-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
delete process.env.SKLUBOT_NATIVE_TERMINAL;
delete process.env.PAGES_ORIGIN;

const { api,site } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const studio = await import("../src/developerstudio.js");

let jar = "";
async function call(method: string, url: string, cookie?: string) {
  const res = await api.request(url, { method, headers: { cookie: cookie ?? jar } });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  return res;
}
async function signup(email: string, cookie?: string) {
  const res = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", cookie: cookie ?? "" }, body: JSON.stringify({ email, name: "Demo", password: "motdepasse1" }) });
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

/** The names and contents of a ZIP written by zipwrite.ts (local headers only; stored or deflate). */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8), size = buf.readUInt32LE(at + 18), nameLen = buf.readUInt16LE(at + 26), extra = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString("utf8");
    const body = buf.subarray(at + 30 + nameLen + extra, at + 30 + nameLen + extra + size);
    out.set(name, (method === 8 ? inflateRawSync(body) : body).toString("utf8"));
    at += 30 + nameLen + extra + size;
  }
  return out;
}

let bot = "", other = "", root = "";
const lib = (rel: string) => path.join(root, rel);

test("setup: an owner with a demo project, and another account", async () => {
  jar = await signup("dev-owner@example.test");
  const res = await api.request("/bots", { method: "POST", headers: { "content-type": "application/json", cookie: jar }, body: JSON.stringify({ name: "Demo Dev" }) });
  bot = ((await res.json()) as any).bot.id;
  other = await signup("dev-other@example.test");
  root = path.join(config.workspaceDir, bot);
  mkdirSync(lib("demo-site/assets"), { recursive: true });
  mkdirSync(lib("demo-site/node_modules/pkg"), { recursive: true });
  mkdirSync(lib("demo-site/.git"), { recursive: true });
  writeFileSync(lib("demo-site/index.html"), "<!doctype html><h1>Boutique fictive</h1>");
  writeFileSync(lib("demo-site/assets/app.js"), "console.log('demo');");
  writeFileSync(lib("demo-site/.gitignore"), "node_modules\n");
  writeFileSync(lib("demo-site/.env"), "API_KEY=not-a-real-key");
  writeFileSync(lib("demo-site/node_modules/pkg/index.js"), "x");
  writeFileSync(lib("demo-site/.git/config"), "[core]");
  writeFileSync(lib("notes.md"), "# Notes\n");
});

test("status: tools on and off with a reason, never a bare « unavailable »; owner only", async () => {
  const r = await call("GET", `/bots/${bot}/developer`);
  assert.equal(r.status, 200);
  const s = await r.json() as any;
  assert.equal(s.terminal.on, false);
  assert.equal(s.terminal.off, "setting", "the opt-in terminal is off and says why");
  assert.deepEqual(s.livePreview, { on: false, off: "origin" });
  assert.equal(s.computer, "none", "no computer started in this test: the studio still offers files and export");
  assert.equal(s.runningJobs, 0);
  assert.equal(s.independentWorkspace, false, "no Linux bot: no independent workspace promise");
  assert.equal(s.sshComputers, 0);
  assert.equal(s.export.maxFiles, studio.EXPORT_LIMITS.maxFiles);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await call("GET", `/bots/${bot}/developer`, other)).status, 404, "another account sees no such bot");
  assert.equal((await call("GET", `/bots/not-a-bot/developer`)).status, 404);
});

test("status: static pages address does not turn on the live server preview", async()=>{
 const orig=config.publicUrl,old=process.env.PAGES_ORIGIN;
 try{
  config.publicUrl="https://app.example.test";
  for(const [address,reason] of [["https://app.example.test:8443","origin"],["https://pages.example.test","runtime"]] as const){
   process.env.PAGES_ORIGIN=address;
   const res=await call("GET",`/bots/${bot}/developer`);
   assert.equal(res.status,200);
   const s=await res.json() as any;
   assert.deepEqual(s.livePreview,{on:false,off:reason});
   assert.ok(!JSON.stringify(s).includes(address),"configuration address is not returned");
   assert.equal((await call("GET",`/bots/${bot}/developer`,other)).status,404);
  }
 }finally{config.publicUrl=orig;if(old===undefined)delete process.env.PAGES_ORIGIN;else process.env.PAGES_ORIGIN=old;}
});

test("export: a folder as a ZIP, without .git, node_modules or hidden secrets", async () => {
  const r = await call("GET", `/bots/${bot}/developer/export?path=demo-site`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/zip");
  assert.match(r.headers.get("content-disposition") ?? "", /filename="demo-site\.zip"/);
  const files = unzip(Buffer.from(await r.arrayBuffer()));
  assert.deepEqual([...files.keys()].sort(), [".gitignore", "assets/app.js", "index.html"]);
  assert.equal(files.get("index.html"), "<!doctype html><h1>Boutique fictive</h1>");
  const all = unzip(Buffer.from(await (await call("GET", `/bots/${bot}/developer/export`)).arrayBuffer()));
  assert.ok(all.has("notes.md") && all.has("demo-site/index.html"), "an empty path is the whole library");
});

test("export refuses: another account, outside the library, a link, a missing folder, past a bound", { skip: process.platform === "win32" ? "Windows host: symbolic links need Developer Mode" : false }, async () => {
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=demo-site`, other)).status, 404);
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=../`)).status, 400);
  symlinkSync("/etc", lib("link"));
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=link`)).status, 400, "never through a link");
  symlinkSync("/etc/hostname", lib("demo-site/leak.txt"));
  const files = unzip(Buffer.from(await (await call("GET", `/bots/${bot}/developer/export?path=demo-site`)).arrayBuffer()));
  assert.ok(!files.has("leak.txt"), "a link inside the folder is left out");
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=nothing-here`)).status, 404);
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=notes.md`)).status, 404, "a file is not a folder");
  const keep = studio.EXPORT_LIMITS.maxFiles;
  studio.EXPORT_LIMITS.maxFiles = 1;
  try {
    const r = await call("GET", `/bots/${bot}/developer/export?path=demo-site`);
    assert.equal(r.status, 413);
    assert.equal(((await r.json()) as any).code, "too_many", "refused whole, never a partial archive");
  } finally { studio.EXPORT_LIMITS.maxFiles = keep; }
});

test("a big export lets the rest of the server answer, is packed as before, and is one at a time per account", async () => {
  mkdirSync(lib("big"), { recursive: true });
  for (let i = 0; i < 400; i++) writeFileSync(lib(`big/file-${String(i).padStart(3, "0")}.txt`), `${i} ${"some fictitious text, line after line\n".repeat(800)}`);
  let turns = 0, going = true;
  const count = () => { turns++; if (going) setImmediate(count); };
  setImmediate(count);
  const first = call("GET", `/bots/${bot}/developer/export?path=big`);
  // Asked again before the first one is ready (another tab, an impatient click).
  const second = call("GET", `/bots/${bot}/developer/export?path=big`);
  const [a, b] = await Promise.all([first, second]);
  going = false;
  assert.equal(a.status, 200);
  assert.ok(turns >= 50, `the server got ${turns} turns while the ZIP was made`);
  const files = unzip(Buffer.from(await a.arrayBuffer()));
  assert.equal(files.size, 400);
  assert.match(files.get("file-399.txt")!, /^399 some fictitious text/);
  assert.equal(b.status, 429);
  assert.equal(((await b.json()) as any).code, "busy");
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=demo-site`)).status, 200, "the next one, once it is done");
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=nowhere`)).status, 404);
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=demo-site`)).status, 200, "a refused one does not hold the next");
});

test("a file the bot removes while the ZIP is being made does not fail the export", async () => {
  mkdirSync(lib("busy/old"), { recursive: true });
  for (let i = 0; i < 300; i++) writeFileSync(lib(`busy/file-${String(i).padStart(3, "0")}.txt`), "some fictitious text, line after line\n".repeat(800));
  writeFileSync(lib("busy/old/draft.txt"), "draft");
  const pending = call("GET", `/bots/${bot}/developer/export?path=busy`);
  setTimeout(() => { rmSync(lib("busy/file-299.txt")); rmSync(lib("busy/old"), { recursive: true }); }, 15);
  const res = await pending;
  assert.equal(res.status, 200, await res.clone().text().then((t) => t.slice(0, 200)));
  const files = unzip(Buffer.from(await res.arrayBuffer()));
  assert.equal(files.size, 299);
  assert.ok(files.has("file-298.txt") && !files.has("old/draft.txt"));
});

test("the ZIP made without blocking is the same, byte for byte, as writeZip's", async () => {
  const { writeZip, writeZipAsync } = await import("../src/zipwrite.js");
  const mtime = new Date(2026, 0, 2, 3, 4, 6);
  const files = [{ name: "a/é.txt", data: "text ".repeat(500), mtime }, { name: "empty", data: "", mtime }, { name: "raw.bin", data: Buffer.from([1, 2, 3]), mtime }];
  assert.ok((await writeZipAsync(files)).equals(writeZip(files)));
  assert.ok((await writeZipAsync([])).equals(writeZip([])));
});

test("terminal native routes are mounted after auth and are private even when disabled", async () => {
  const base = "/bots/" + bot + "/terminals";
  assert.equal((await api.request(base)).status,401);
  const own = await call("GET",base);
  assert.equal(own.status,200);
  assert.match(own.headers.get("cache-control") ?? "",/no-store/);
  assert.deepEqual(await own.json(),{enabled:false,online:false,sessions:[],off:"setting"});
  assert.equal((await call("GET",base,other)).status,404);
  assert.equal((await call("POST",base,other)).status,404);
  assert.equal((await call("GET",base+"/pty-"+"a".repeat(32),other)).status,404);
  assert.equal((await call("DELETE",base+"/pty-"+"a".repeat(32),other)).status,404);
  assert.equal((await call("POST",base+"/pty-"+"a".repeat(32)+"/input",other)).status,404);
  const profiles = "/bots/"+bot+"/terminal-ssh-profiles";
  assert.deepEqual(await (await call("GET",profiles)).json(),{profiles:[]});
  assert.equal((await call("GET",profiles,other)).status,404);
  assert.equal((await call("POST",base)).status,404);
  assert.equal((await call("POST",base+"/ssh",other)).status,404);
  assert.equal((await call("POST",base+"/launch",other)).status,404);
  assert.equal((await call("GET",`/bots/${bot}/jobs/j0123456789/output`,other)).status,404);
  assert.equal((await call("GET",`/bots/${bot}/jobs/j0123456789/output`)).status,404);
});

test("export policy applies to explicitly chosen roots and all descendants", async () => {
  const exportPath = (name: string) => "/bots/" + bot + "/developer/export?path=" + encodeURIComponent(name);
  for (const dir of [".git", ".ssh", ".env.d", "node_modules", "NODE_MODULES", ".editorconfig"]) {
    mkdirSync(lib("policy-check/" + dir), { recursive: true });
    writeFileSync(lib("policy-check/" + dir + "/fixture.txt"), "not a real credential");
  }
  writeFileSync(lib("policy-check/.gitignore"), "node_modules\n");
  writeFileSync(lib("policy-check/hello.js"), "console.log('demo');");
  for (const dir of [".git", ".ssh", ".env.d", "node_modules", "NODE_MODULES", ".editorconfig", "../policy-check/.git"]) {
    const response = await call("GET", exportPath("policy-check/" + dir));
    assert.equal(response.status, 400, dir + " cannot be exported by directly choosing it");
    assert.equal(((await response.json()) as any).code, "path");
  }
  const ordinary = await call("GET", exportPath("policy-check"));
  assert.equal(ordinary.status, 200);
  assert.deepEqual([...unzip(Buffer.from(await ordinary.arrayBuffer())).keys()].sort(), [".gitignore", "hello.js"]);
  assert.equal((await call("GET", exportPath("policy-check/.git"), other)).status, 404);
});

test("export rejects an archive whose Unix filename would become a traversal entry", { skip: process.platform === "win32" }, async () => {
  mkdirSync(lib("unsafe-name"), { recursive: true });
  const malicious = lib("unsafe-name/safe\\..\\..\\escape.txt");
  writeFileSync(malicious, "fictitious file");
  try {
    const response = await call("GET", "/bots/" + bot + "/developer/export?path=unsafe-name");
    assert.equal(response.status, 400);
    assert.equal(((await response.json()) as any).code, "path");
  } finally { rmSync(malicious); }
});


test("private HTML snapshot: exact saved creation, one-use isolated host, no publish; stale and revoked grants denied",async()=>{
 const publicUrl=config.publicUrl,old=process.env.PAGES_ORIGIN;
 const post=(path:string,body:unknown,cookie=jar)=>api.request(path,{method:"POST",headers:{cookie,"content-type":"application/json"},body:JSON.stringify(body)});
 try{
  config.publicUrl="https://app.example.test";process.env.PAGES_ORIGIN="https://pages.example.test";
  const created=await post("/creations",{botId:bot,title:"Private snapshot fixture",kind:"app"});assert.equal(created.status,201);
  const c=(await created.json() as any).creation;
  const snapshotHtml="<!doctype html><h1>Boutique fictive</h1>";
  writeFileSync(lib("demo-site/index.html"),snapshotHtml);
  const file={kind:"library",path:"demo-site/index.html",bytes:Buffer.byteLength(snapshotHtml),digest:createHash("sha256").update(snapshotHtml).digest("hex")};
  const save=(baseVersionId:string|null)=>post(`/creations/${c.id}/versions`,{baseVersionId,summary:"fixture",files:[file]});
  const first=await save(null);assert.ok(first.ok);const v=(await first.json() as any).version;
  const path=`/bots/${bot}/developer/previews`;
  const listed=await call("GET",path);assert.equal(listed.status,200);
  assert.ok((await listed.json() as any).projects.some((p:any)=>p.projectId===c.id&&p.version===v.id));
  const input={kind:"creation",projectId:c.id,version:v.id};
  assert.equal((await post(path,input,other)).status,404);
  const grant=await post(path,input);assert.equal(grant.status,200);const g=await grant.json() as any;
  const frame=(g:any,host="pages.example.test",origin="https://app.example.test")=>site.request("https://"+host+"/p/dev-preview",{method:"POST",headers:{host,origin,"sec-fetch-dest":"iframe","content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({ticket:g.ticket}).toString()});
  assert.equal((await site.request(g.url,{headers:{host:"pages.example.test"}})).status,404);
  assert.equal((await frame(g,"pages.example.test","https://evil.test")).status,404);
  assert.equal((await frame(g,"app.example.test")).status,404);
  const opened=await frame(g);assert.equal(opened.status,200);assert.equal(await opened.text(),"<!doctype html><h1>Boutique fictive</h1>");
  assert.match(opened.headers.get("content-security-policy")??"",/sandbox;.*script-src 'none'.*connect-src 'none'/);
  assert.equal(opened.headers.get("set-cookie"),null);assert.equal((await frame(g)).status,404);
  const pending=await post(path,input);assert.equal(pending.status,200);const oldGrant=await pending.json() as any;
  const second=await save(v.id);assert.ok(second.ok);const v2=(await second.json() as any).version;
  assert.equal((await frame(oldGrant)).status,404);assert.equal((await post(path,input)).status,404);
  const valid=await post(path,{...input,version:v2.id});assert.equal(valid.status,200);const again=await valid.json() as any;
  assert.equal((await post(path+"/revoke",{ticket:again.ticket},other)).status,404);
  assert.deepEqual(await (await post(path+"/revoke",{ticket:again.ticket})).json(),{revoked:true});
  assert.equal((await frame(again)).status,404);
 }finally{config.publicUrl=publicUrl;if(old===undefined)delete process.env.PAGES_ORIGIN;else process.env.PAGES_ORIGIN=old;}
});
