import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium; try { ({ chromium } = await import("playwright")); } catch {}
test("official native connector hides technical setup, opens its local sign-in and keeps advanced BYO", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120000 }, async t => {
  const {createServer} = await import("vite");
  const fixture = `
import React from "react";
import {createRoot} from "react-dom/client";
import {useStore} from "/src/store.ts";
import {NativeCatalogCard} from "/src/components/NativeApps.tsx";
const entry={id:"gmail",native:"gmail",name:"Gmail",description:"Mail"};
const state={apps:[{id:"gmail",name:"Gmail",vendor:"google",scopes:["openid"],managed:true}],vendors:[{vendor:"google",name:"Google",configured:false,clientId:null,steps:["Manual step"],docs:[],redirectUri:location.origin+"/callback"}],accounts:[]};
useStore.setState({native:state,loadNative:async()=>{}});
window.setManaged=(managed)=>useStore.setState({native:{...state,apps:[{...state.apps[0],managed}]}});
createRoot(document.getElementById("root")).render(React.createElement(NativeCatalogCard,{entry,open:true,onToggle:()=>{}}));`;
  const vite = await createServer({root, logLevel:"error",server:{port:0},plugins:[{
    name:"managed-fixture", resolveId(id){if(id==="/native-managed-fixture.js")return root+"/native-managed-fixture.js";},
    load(id){if(id===root+"/native-managed-fixture.js")return fixture;}
  }]}); await vite.listen();
  t.after(()=>vite.close());
  const browser = await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  try {
    const base=vite.resolvedUrls.local[0];
    const page=await browser.newPage({locale:"en-US"}); const posted=[];
    await page.route("**/__native-managed-test",r=>r.fulfill({contentType:"text/html",body:'<div id="root"></div><script>window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/native-managed-fixture.js"></script>'}));
    await page.route("**/api/native/accounts",r=>{posted.push(r.request().postDataJSON());return r.fulfill({json:{authorizeUrl:base+"local-idp-signin"}});});
    await page.route("**/local-idp-signin",r=>r.fulfill({body:"Fake IdP"}));
    page.on("pageerror",error=>console.error(error.message));
    await page.goto(base+"__native-managed-test");
    const official=page.locator("form.native-add button[type=submit]"); await official.waitFor();
    assert.equal(await page.locator("form.native-setup").count(),0);
    const popupPromise=page.waitForEvent("popup"); await official.click();
    const popup=await popupPromise; await popup.waitForURL("**/local-idp-signin");
    assert.equal(posted.length,1); assert.equal(posted[0].oauthMode,"managed"); assert.equal(posted[0].app,"gmail"); await popup.close();
    await page.evaluate(()=>window.setManaged(false));
    await page.getByRole("status").waitFor();
    assert.equal(await page.locator("form.native-setup, form.native-add").count(),0);
    const advanced=page.locator(".catalog-form button.link").first(); await advanced.click();
    await page.locator("form.native-setup").waitFor();
    assert.equal(await page.locator("form.native-add").count(),0);
    assert.equal(posted.length,1);
  } finally {await browser.close();}
});
