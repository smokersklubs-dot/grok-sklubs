import {backgroundReplaced,addTextLayer,setImageCrop,setRetouch,createDoc} from "../src/lib/creative-graphics/editor.ts";
import assert from "node:assert/strict"; import {test} from "node:test";
const d=addTextLayer(setImageCrop(setRetouch(createDoc(800,600),{brightness:25}),{left:10,top:0,right:0,bottom:0}),"Texte",{x:10,y:15});
test("background replacement does not reset dimensions, layers, retouch or crop",()=>{
 const n=backgroundReplaced(d);assert.deepEqual({...n,rev:d.rev},d);assert.equal(n.rev,d.rev+1);assert.notEqual(n,d);
});

import { mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"))}catch{}
test("Canvix confirms changed prompt before one generation and keeps text/geometry on response", {skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium&&"Playwright missing"),timeout:120_000},async t=>{
 const {createServer}=await import("vite"), original="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAAcSURBVBiVY/zPwPCfAQkwMjAwIvOZGAiA4aEAABRGAhC+/PBqAAAAAElFTkSuQmCC", generated="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAAXSURBVBiVY2TAAP//I/OYMBWgguGhAADwbgIOlAVleAAAAABJRU5ErkJggg==";
 const server=await createServer({root:new URL("../",import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:"error"});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});t.after(()=>browser.close());const page=await browser.newPage();
 const errors=[],requests=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/api/design/image/status",r=>r.fulfill({json:{configured:true,model:"fixture",ownKey:true,cost:{usd:0.1,known:true,free:false}}}));
 await page.route("**/api/design/image",r=>{requests.push(r.request().postDataJSON());return r.fulfill({json:{src:generated}})});
 const url=server.resolvedUrls.local[0]+"replacement-test.html";
 const body=await server.transformIndexHtml("/replacement-test.html",`<!doctype html><html lang="fr"><body><div id="root"></div><script type="module">import React from "react";import {createRoot} from "react-dom/client";import {CanvixEditor} from "/src/components/CanvixEditor.tsx";import {setLocale} from "/src/i18n/index.ts";await setLocale("fr");createRoot(document.getElementById("root")).render(React.createElement(CanvixEditor,{input:{imageUrl:${JSON.stringify(original)},preview:{kind:"library",name:"source.png",path:"uploads/source.png"},files:[],baseVersionId:null},title:"Test",botId:"b",creationId:"c",onClose(){}}));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:"text/html",body}));await page.goto(url);await page.locator(".canvix-canvas-wrap canvas").waitFor();
 await page.getByLabel("Texte",{exact:true}).fill("Texte intact");await page.getByRole("button",{name:"Ajouter un texte"}).click();await page.getByLabel("Décris l’image à générer",{exact:true}).fill("Premier prompt");await page.getByRole("button",{name:"Générer l’image",exact:true}).click();assert.equal(requests.length,0);
 await page.getByLabel("Décris l’image à générer",{exact:true}).fill("Deuxième prompt");await page.getByRole("button",{name:"Générer l’image",exact:true}).click();assert.equal(requests.length,0);await page.getByRole("button",{name:/Confirmer/}).click();
 await page.getByRole("button",{name:"Générer l’image",exact:true}).waitFor();assert.equal(requests.length,1);assert.equal(requests[0].prompt,"Deuxième prompt");assert.equal(await page.getByLabel("Texte",{exact:true}).inputValue(),"Texte intact");assert.equal(await page.locator(".canvix-canvas-wrap canvas").evaluate(c=>c.width),8);
 await page.getByRole("button",{name:/Annuler.*Image/}).click();assert.equal(await page.getByLabel("Texte",{exact:true}).inputValue(),"Texte intact");assert.deepEqual(errors,[]);
});
