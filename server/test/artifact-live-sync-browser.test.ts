import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * ART-13 dans un vrai navigateur : vrai ArtifactFrame, vraie iframe isolée (CSP sandbox), vrai MessageChannel, vrai SDK.
 * Un événement « artifactData » du flux d'événements arrive au parent ; l'application ne reçoit qu'un avis
 * {scope, collection} via window.sklubot.onChange, et la relecture qu'elle déclenche attend l'approbation humaine.
 * Seuls le compte, les réponses HTTP et les textes traduits sont des éléments de test.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art13-browser-"));
const { build } = await import("esbuild");
const { mustRun } = await import("./require-env.js");
const { withArtifactSDK } = await import("../src/artifacts/sdk.js");

const require = createRequire(import.meta.url);
let chromium: any;
try { chromium = require("playwright").chromium; } catch { /* guarded below */ }
const executablePath = process.env.ARTIFACT_TEST_CHROMIUM || chromium?.executablePath();
const available = chromium && executablePath && existsSync(executablePath);
const dir = fileURLToPath(new URL("../../web/src/", import.meta.url));

const APP = `<!doctype html><html><body><ul id="log"></ul><p id="data">-</p><script>
window.sklubot.onChange(function(n){
  const li=document.createElement("li");li.textContent="change "+n.scope+" "+(n.collection||"*")+" "+Object.keys(n).join(",");
  document.getElementById("log").appendChild(li);
  window.sklubot.load(n.scope).then(function(r){document.getElementById("data").textContent="data "+JSON.stringify(r.value)},
    function(e){document.getElementById("data").textContent="error "+e.message});
});
</script></body></html>`;

function frameBundle(guest: boolean) {
  return build({ bundle: true, write: false, tsconfigRaw: {}, jsx: "automatic", format: "iife",
    stdin: { resolveDir: dir, loader: "tsx", contents: `
      import {createRoot} from "react-dom/client";
      import {ArtifactFrame} from "./components/ArtifactFrame";
      import {handleArtifactDataEvent} from "./lib/artifactLive";
      window.serverEvent=handleArtifactDataEvent;
      createRoot(document.getElementById("root")).render(
        <ArtifactFrame token="test" botId="b" guest={${guest}} title="Preview" src="/p/test/v/3/exp.mac/" style={{width:"100%",height:300}}/>);` },
    plugins: [{ name: "account-fixture", setup(ctx) {
      ctx.onResolve({ filter: /^(\.\.\/store|\.\.?\/i18n)$/ }, a => ({ path: a.path, namespace: "fixture" }));
      ctx.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.path.includes("i18n")
        ? 'export const t=k=>k; export const useLocale=()=>"en"; export const intlLocale=()=>"en"; export const getLocale=()=>"en"'
        : `const state={user:{id:"${guest ? "guest" : "owner"}"},locale:"en",threads:{b:{rows:[]}},addRows(){}};
           export const useStore=Object.assign(fn=>fn(state),{getState:()=>state});` }));
    } }] });
}

test("ART-13: a shared change reaches the open app as a notice; the reload still waits for approval", {
  skip: mustRun("browser", !available && "Chromium not installed"),
}, async () => {
  const bundle = await frameBundle(true);
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-gpu"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    const calls: string[] = [];
    const failures: string[] = [];
    page.on("pageerror", (e: Error) => failures.push(e.message));
    await page.route("**/*", async (route: any) => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== "http://localhost:3001") return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
      if (url.pathname === "/app.js") return route.fulfill({ contentType: "application/javascript", body: bundle.outputFiles[0].text });
      if (url.pathname === "/p/test/v/3/exp.mac/") return route.fulfill({ contentType: "text/html",
        headers: { "Content-Security-Policy": "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'" },
        body: withArtifactSDK(APP, url.searchParams.get("atelier") ?? undefined) });
      calls.push(req.method() + " " + url.pathname + url.search);
      return route.fulfill({ json: { revision: 2, value: { rdv: "fictif" } } });
    });
    const frame = page.frameLocator("iframe");
    await page.goto("http://localhost:3001/");
    await frame.locator("#data").waitFor();
    // The SDK's port is open once the parent accepted the hello; wait for it, then send events from the stream.
    await page.waitForFunction(() => (document.querySelector("iframe") as HTMLIFrameElement)?.contentWindow !== null);
    const send = (ev: unknown) => page.evaluate((e: unknown) => (window as any).serverEvent(e), ev);
    await page.waitForTimeout(300);
    assert.equal(await send({ type: "artifactData", token: "other", scope: "shared", collection: "rdv" }), true);
    await send({ type: "artifactData", token: "test", scope: "shared", collection: "rdv", revision: 2, value: { leaked: true } });
    await frame.getByText("change shared rdv scope,collection").waitFor();
    assert.equal(await frame.locator("li").count(), 1, "another app's change is not forwarded");
    // The app asked to reload: nothing is read before the person approves.
    const review = page.getByRole("button", { name: "Review data before sharing", exact: true });
    await review.waitFor();
    assert.deepEqual(calls, []);
    await review.click();
    await page.getByRole("button", { name: "Share these data", exact: true }).click();
    await frame.getByText('data {"rdv":"fictif"}').waitFor();
    assert.deepEqual(calls, ["GET /api/pages/test/data/shared?version=3"]);
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});

test("ART-13: a lost create acknowledgement never produces a second record or overwrites the original", {
  skip: mustRun("browser", !available && "Chromium not installed"),
}, async () => {
  const bundle = await frameBundle(false);
  const app = `<!doctype html><body><button id="save">Create</button><p id="status"></p><script>
    document.querySelector("#save").onclick = async function(){
      const entries = window.sklubot.records("quotes");
      const first = await entries.create({ total: 14 });
      const second = await entries.update(first.id, { total: 99 }, first.revision);
      document.querySelector("#status").textContent = [first.id, first.queued, second.queued].join(" ");
    };
  </script></body>`;
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-gpu"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(7000);
      const failures: string[] = [];
      const requests: { method: string; path: string; id?: string; account: string }[] = [];
      let reconnect = false;
      page.on("pageerror", (e: Error) => failures.push(e.message));
      await page.route("**/*", async (route: any) => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== "http://localhost:3001") return route.abort();
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
        if (url.pathname === "/app.js") return route.fulfill({ contentType: "application/javascript", body: bundle.outputFiles[0].text });
        if (url.pathname === "/p/test/v/3/exp.mac/") return route.fulfill({ contentType: "text/html",
          headers: { "Content-Security-Policy": "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'" },
          body: withArtifactSDK(app, url.searchParams.get("atelier") ?? undefined) });
        requests.push({ method: req.method(), path: url.pathname + url.search, id: req.postDataJSON()?.id, account: req.headers()["x-sklubot-account"] });
        if (!reconnect) return route.abort("connectionreset");
        // The first POST was committed, but its response never arrived. A repeat with the same id conflicts.
        return route.fulfill({ status: req.postDataJSON()?.id === requests[0].id ? 409 : 200, json: {} });
      });
      await page.goto("http://localhost:3001/");
      const frame = page.frameLocator("iframe");
      await frame.locator("#save").click();
      const approve = page.getByRole("button", { name: "Save these data", exact: true });
      await approve.waitFor();
      assert.equal(requests.length, 0);
      await approve.click();
      await page.getByText(/^Offline: changes waiting.*\(1\)$/).waitFor();
      assert.equal(requests.length, 1);
      const id = requests[0].id!;
      assert.match(id, /^[A-Za-z0-9_-]{20}$/);
      await approve.click();
      await frame.getByText(id + " true true", { exact: true }).waitFor();
      await page.getByText(/^Offline: changes waiting.*\(2\)$/).waitFor();
      reconnect = true;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.getByText(/^Changes not sent:.*\(2\)$/).waitFor();
      const path = "/api/pages/test/records/personal/quotes";
      const post = { method: "POST", path: path + "?version=3", id, account: "owner" };
      assert.deepEqual(requests, [post, post], "the provisional update never goes upstream without a confirmed create receipt");
      assert.equal(await page.getByText(/^Offline: changes waiting/).count(), 0);
      assert.deepEqual(failures, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test("ART-13: a confirmed create with a newer record generation flushes its approved provisional edit", {
  skip: mustRun("browser", !available && "Chromium not installed"),
}, async () => {
  const bundle=await frameBundle(false);
  const app=`<!doctype html><body><button id="save">Create</button><p id="status"></p><script>
    document.querySelector("#save").onclick = async function(){
      const entries=window.sklubot.records("quotes");
      const first=await entries.create({total:14});
      const second=await entries.update(first.id,{total:99},first.revision);
      document.querySelector("#status").textContent=[first.id,first.queued,second.queued].join(" ");
    };
  </script></body>`;
  const browser=await chromium.launch({executablePath,headless:true,args:["--disable-gpu"]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(7000);
    const calls: {method:string,path:string,body:any}[]=[];
    const failures:string[]=[];let online=false;
    page.on("pageerror",(e:Error)=>failures.push(e.message));
    await page.route("**/*",async (route:any)=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!=="http://localhost:3001")return route.abort();
      if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/app.js"></script>'});
      if(url.pathname==="/app.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
      if(url.pathname==="/p/test/v/3/exp.mac/")return route.fulfill({contentType:"text/html",headers:{"Content-Security-Policy":"sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'"},body:withArtifactSDK(app,url.searchParams.get("atelier")??undefined)});
      const body=req.postDataJSON();calls.push({method:req.method(),path:url.pathname+url.search,body});
      if(!online)return route.abort("connectionreset");
      if(req.method()==="POST")return route.fulfill({status:201,json:{id:body.id,revision:8,value:body.value}});
      if(req.method()==="PUT"&&body.revision===8)return route.fulfill({status:200,json:{id:url.pathname.split("/").at(-1),revision:9,value:body.value}});
      return route.fulfill({status:409,json:{error:"conflict"}});
    });
    await page.goto("http://localhost:3001/");
    const frame=page.frameLocator("iframe");
    const approve=page.getByRole("button",{name:"Save these data",exact:true});
    await frame.locator("#save").click();await approve.waitFor();await approve.click();
    await page.getByText(/^Offline: changes waiting.*\(1\)$/).waitFor();
    await approve.click();
    await page.getByText(/^Offline: changes waiting.*\(2\)$/).waitFor();
    const id=calls[0].body.id;
    await frame.getByText(id+" true true",{exact:true}).waitFor();
    assert.equal(calls.length,1,"do not send a provisional revision");
    online=true;
    await page.evaluate(()=>window.dispatchEvent(new Event("online")));
    await page.getByText(/^Offline: changes waiting/).waitFor({state:"hidden"});
    assert.deepEqual(calls.map(x=>[x.method,x.body]),[["POST",{id,value:{total:14}}],["POST",{id,value:{total:14}}],["PUT",{value:{total:99},revision:8}]]);
    assert.equal(await page.getByText(/^Changes not sent:/).count(),0);
    assert.deepEqual(failures,[]);
  } finally {await browser.close();}
});
