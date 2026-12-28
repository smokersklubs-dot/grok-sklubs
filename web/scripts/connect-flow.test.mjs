// « Doit marcher » (24/11): in « Connecter des applis », choosing an app first shows a short connect screen (how you
// connect, what is kept, one button) — nothing is added, and nothing says « Connectée » / « Ajouté », until the owner
// confirms there. Runs the real ConnectorsModal in the dev gallery (GalleryComfort7.tsx, view=connect) in Chromium.
import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("Connecter des applis: a connect screen comes before anything is added", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout: 120_000 }, async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
    const base=server.resolvedUrls.local[0];
    const url=base+"?dev=gallery&embed=1&section=confort7&view=connect";
    const anonymous=await browser.newPage({locale:"fr-FR"});
    await anonymous.goto(url+"&signedOut=1",{waitUntil:"networkidle"});
    const state=await anonymous.evaluate(async()=>{ const {useStore}=await import("/src/store.ts"); return {user:useStore.getState().user,selectedId:useStore.getState().selectedId}; });
    assert.equal(state.user,null);
    assert.ok(state.selectedId,"gallery initialized; there is actually no signed-in account");
    assert.equal(await anonymous.getByRole("button",{name:"Ajouter Notion"}).count(),0);
    assert.equal(await anonymous.locator("form.catalog-form").count(),0);
    await anonymous.close();
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR" });
      await page.goto(url, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Ajouter Notion" }).waitFor();
      // Count what is sent from here on (the gallery's fake API sits on window.fetch).
      await page.evaluate(() => { const f = window.fetch; window.__sent = []; window.fetch = (i, init) => { if ((init?.method ?? "GET") !== "GET") window.__sent.push(String(i)); return f(i, init); }; });
      const says = async () => (await page.locator("body").innerText());
      assert.doesNotMatch(await says(), /Connectée|Ajouté/);
      for (const [app, screen, button] of [
        ["Notion", /Tu te connectes sur la page de Notion/, "Se connecter avec Notion"],
        ["Linear", /Jeton d’accès[\s\S]*Conservé sur ton serveur/, "Connecter"],
        ["Docs publiques", /Pas besoin de jeton d’accès : un clic suffit\./, "Connecter"],
      ]) {
        await page.getByRole("button", { name: `Ajouter ${app}` }).click();
        const form = page.locator("form.catalog-form");
        await form.waitFor();
        assert.match(await form.innerText(), screen, `${app}: the connect screen says how`);
        assert.equal(await form.getByRole("button", { name: button }).count(), 1, `${app}: one button to connect`);
        assert.doesNotMatch(await says(), /Connectée|Ajouté/, `${app}: nothing says added yet`);
        assert.deepEqual(await page.evaluate(() => window.__sent), [], `${app}: nothing was sent`);
        await page.getByRole("button", { name: `Ajouter ${app}` }).click(); // the same button, now « Annuler »
        await form.waitFor({ state: "detached" });
      }
      await page.close();
    }

    // Only the owner clicking an actual confirm creates a generic OAuth connector, then opens the local fake IdP.
    // The test uses no external domain, token, or provider call.
    for(const switchAt of [null,"add","oauth"]){
      const page=await browser.newPage({locale:"fr-FR"});
      await page.goto(url,{waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Ajouter Notion"}).waitFor();
      let providerVisits=0;
      await page.context().route("**/fake-local-idp",r=>{providerVisits++;return r.fulfill({body:"Fake local IDP"});});
      await page.evaluate(async (switchAt)=>{
        const f=window.fetch;
        const {useStore}=await import("/src/store.ts");
        window.__sent=[];
        window.fetch=async (i,init)=>{
          const path=String(i), method=init?.method??"GET";
          if(method!=="GET")window.__sent.push({path,account:new Headers(init?.headers).get("X-Sklubot-Account")});
          const kind=method==="POST"&&path==="/api/connectors"?"add":method==="POST"&&path==="/api/connectors/fixture-notion/oauth/start"?"oauth":null;
          if(!kind)return f(i,init);
          if(kind===switchAt)await new Promise(resolve=>{window.__releaseConnector=resolve;});
          const body=kind==="add"?{connector:{id:"fixture-notion",name:"Notion",url:"https://mcp.notion.com/mcp",auth:"oauth",status:"needs_auth",tools:[]}}:{authorizeUrl:location.origin+"/fake-local-idp"};
          return new Response(JSON.stringify(body),{headers:{"Content-Type":"application/json"}});
        };
        window.__switchAccount=()=>useStore.setState({user:{...useStore.getState().user,id:"gallery-other",email:"other@example.test"}});
      },switchAt);
      await page.getByRole("button",{name:"Ajouter Notion"}).click();
      const popupEvent=page.waitForEvent("popup");
      await page.locator("form.catalog-form").getByRole("button",{name:"Se connecter avec Notion"}).click();
      const popup=await popupEvent;
      if(switchAt){
        await page.waitForFunction(()=>typeof window.__releaseConnector==="function");
        const closed=popup.waitForEvent("close");
        await page.evaluate(()=>{window.__switchAccount();window.__releaseConnector();});
        await closed;
        const posts=await page.evaluate(()=>window.__sent);
        assert.deepEqual(posts,switchAt==="add"?[{path:"/api/connectors",account:"gallery-user"}]:[
          {path:"/api/connectors",account:"gallery-user"},
          {path:"/api/connectors/fixture-notion/oauth/start",account:"gallery-user"},
        ],"a stale result cannot start another write or send the new account credentials");
        assert.equal(providerVisits,0,"old popup must never visit the IdP after account switch");
      }else{
        await popup.waitForURL("**/fake-local-idp");
        assert.deepEqual(await page.evaluate(()=>window.__sent),[
          {path:"/api/connectors",account:"gallery-user"},
          {path:"/api/connectors/fixture-notion/oauth/start",account:"gallery-user"},
        ]);
        assert.doesNotMatch(await page.locator("body").innerText(),/Connectée|Ajouté/,"opening an OAuth page is not a confirmed connection");
        assert.equal(providerVisits,1);
        await popup.close();
      }
      await page.close();
    }
  } finally { await browser?.close(); await server.close(); }
});
