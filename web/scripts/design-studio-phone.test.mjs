// Design Studio on a phone: the drawing has a real height, nothing covers the page buttons, and the finger can always
// scroll from the drawing to the pages and the layers. On a computer nothing scrolls, as before.
// And in both themes, the words written on a blank page are readable. The real component and style sheets in Chromium.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/design-studio-phone.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import DesignStudio from "/src/components/DesignStudio.tsx";
import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/shell.css"; import "/src/styles/panels.css"; import "/src/styles/adaptive.css"; import "/src/styles/atelier.css";
import { localeReady } from "/src/i18n/index.ts";
await localeReady;
createRoot(document.getElementById("root")).render(React.createElement(DesignStudio, { onClose() {} }));
</script></body></html>`;

async function open(width, height, phone = true, theme = "light", accountSetup) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "fr-FR", hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: "test" } }));
  const url = `${base}design-phone.html`;
  let html=HTML.replace('lang="fr"', `lang="fr" data-theme="${theme}"`);
  if(accountSetup){await accountSetup(page);html=html.replace('await localeReady;','import {useStore} from "/src/store.ts"; await localeReady; useStore.setState({user:{id:"design-owner"}});');}
  const body = await server.transformIndexHtml("/design-phone.html", html);
  await page.route(url, (r) => r.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.locator(".ds-canvas canvas").first().waitFor({ state: "attached", timeout: 45_000 });
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; });
/** What is under the middle of an element once it is scrolled into view: itself, or what covers it. */
const reach = (loc) => loc.evaluate((e) => {
  e.scrollIntoView({ block: "center", behavior: "instant" });
  const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return hit === e || e.contains(hit) ? "ok" : `covered by ${hit?.className || hit?.tagName || "nothing"}`;
});

for (const [w, h] of [[390, 664], [390, 844], [430, 932]]) {
  test(`phone ${w}x${h}: the drawing is there, and every button can be reached`, { skip, timeout: 120_000 }, async () => {
    const { page, ctx, errors } = await open(w, h);
    try {
      const stage = await box(page, ".ds-stage"), rail = await box(page, ".ds-rail");
      assert.ok(stage.h >= h * 0.4, `drawing area ${Math.round(stage.w)}x${Math.round(stage.h)}`);
      assert.ok(stage.y + stage.h <= rail.y + 1, `the whole drawing area shows on opening, above the tools (${Math.round(stage.bottom)} > ${Math.round(rail.y)})`);
      await page.locator(".ds-tool", { hasText: "Rectangle" }).click();
      const canvas = await box(page, ".ds-canvas canvas");
      assert.ok(canvas.w >= 200 && canvas.h >= 200, `the drawing is ${Math.round(canvas.w)}x${Math.round(canvas.h)}`);
      // The zoom bar sits under the drawing, whole, and stays there once zoomed in: the finger could not bring it back.
      const zoomBar = async () => { const s = await box(page, ".ds-stage"), z = await box(page, ".ds-zoom"); return { z, out: Math.round(Math.max(0, z.bottom - s.bottom, s.y - z.y)) }; };
      const rest = await zoomBar();
      assert.equal(rest.out, 0, "the zoom bar is whole inside the drawing area");
      assert.ok(rest.z.y >= canvas.bottom, `the zoom bar is below the drawing (${rest.z.y} < ${canvas.bottom})`);
      for (let i = 0; i < 4; i++) await page.locator(".ds-zoom .ds-ico").nth(1).click();
      assert.ok((await box(page, ".ds-canvas canvas")).h > stage.h, "zoomed in");
      assert.equal((await zoomBar()).out, 0, "and still there once zoomed in");
      await page.locator(".ds-zval").click();
      for (const name of ["Dupliquer la page", "Retirer la page", /^Voir l.animation/]) assert.equal(await reach(page.getByRole("button", { name })), "ok", String(name));
      assert.equal(await reach(page.locator(".ds-layers li").first()), "ok", "the new layer's line");
      for (const name of ["Annuler", "Exporter en JSON"]) assert.equal(await reach(page.locator(`.ds-top [title="${name}"], .ds-top [aria-label="${name}"]`).first()), "ok", name);
      assert.equal(await reach(page.locator(".ds-tool", { hasText: "Texte" })), "ok", "the tools stay at hand");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll of the page");
      // The finger: on the drawing it moves the layers, beside it and on the panels it scrolls.
      const touch = (sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).touchAction);
      assert.equal(await touch(".ds-canvas"), "none");
      assert.notEqual(await touch(".ds-stage"), "none");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test("the other screens still scroll on a phone, and the computer layout does not", { skip, timeout: 120_000 }, async () => {
  const phone = await open(390, 664);
  try {
    await phone.page.getByRole("button", { name: "Formats et modèles" }).click();
    const last = phone.page.locator(".ds button:visible").last();
    assert.equal(await reach(last), "ok");
    assert.deepEqual(phone.errors, []);
  } finally { await phone.ctx.close(); }
  const pc = await open(1280, 800, false);
  try {
    const m = await pc.page.locator(".ds").evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, y: getComputedStyle(e).overflowY }));
    assert.deepEqual(m, { over: 0, y: "visible" });
    assert.ok((await box(pc.page, ".ds-stage")).h > 400);
    assert.deepEqual(pc.errors, []);
  } finally { await pc.ctx.close(); }
});

/** The contrast between the darkest and the lightest pixel of what the screen really shows there. */
async function contrast(page, clip) {
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (src) => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    let lo = 1, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]); lo = Math.min(lo, l); hi = Math.max(hi, l); }
    return (hi + 0.05) / (lo + 0.05);
  }, png);
}

for (const theme of ["light", "dark"]) {
  test(`the words of a blank page are readable (${theme})`, { skip, timeout: 120_000 }, async () => {
    for (const [w, h, phone, format] of [[390, 664, true, ""], [390, 844, true, ""], [1366, 820, false, ""], [1366, 820, false, "1080x1920"]]) {
      const { page, ctx } = await open(w, h, phone, theme);
      try {
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
        if (format) { await page.locator(`.ds-format:has(option[value="${format}"])`).selectOption(format); await page.waitForTimeout(300); }
        const paper = await box(page, ".ds-canvas canvas");
        for (const sel of phone ? ["strong"] : ["strong", "span"]) {
          const r = await box(page, `.ds-empty-hero ${sel}`);
          // Only what is written on the page itself: beside it, the words have the studio's background, dark or light like them.
          const x = Math.max(r.x, paper.x), y = Math.max(r.y, paper.y), right = Math.min(r.x + r.w, paper.x + paper.w), bottom = Math.min(r.bottom, paper.bottom);
          const got = await contrast(page, { x, y, width: right - x, height: bottom - y });
          assert.ok(got >= 4.5, `${sel} ${w}x${h} ${format}: ${got.toFixed(2)}`);
          if (theme === "dark" && !phone) assert.ok(r.x >= paper.x && r.x + r.w <= paper.x + paper.w, `${sel} ${format}: dark words stay on the light page`);
        }
      } finally { await ctx.close(); }
    }
  });
}

test("Canvix editor crops actual pixels non-destructively, with undo, redo and reopening", {skip,timeout:120_000}, async()=>{
  const {page,ctx,errors}=await open(1280,800,false);
  try{
    const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement("canvas");c.width=100;c.height=40;const g=c.getContext("2d");g.fillStyle="#ff0000";g.fillRect(0,0,50,40);g.fillStyle="#0000ff";g.fillRect(50,0,50,40);return c.toDataURL("image/png").split(",")[1];}),"base64");
    await page.locator('.ds-rail input[type="file"]').setInputFiles({name:"crop-test.png",mimeType:"image/png",buffer:png});
    await page.locator(".ds-layers .ds-name").first().click();
    await page.getByRole("button",{name:"Style"}).click();
    const crop=page.locator('[data-testid="image-crop"]');
    await crop.getByRole("slider",{name:"Gauche",exact:true}).fill("50");
    await page.waitForTimeout(900);
    const doc=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("sklubot.offline.v1.canvix.gallery")));
    let d=await doc();
    assert.equal(d.layers[0].crop.left,50);
    assert.deepEqual([d.layers[0].x,d.layers[0].width],[90,50]);
    const src=d.layers[0].src;
    // Deselect the tiny image: transformer handles are UI chrome, not source pixels.
    await page.locator(".ds-canvas canvas").first().click();
    await page.waitForTimeout(100);
    const pixels=await page.locator(".ds-canvas canvas").first().evaluate((c)=>{
      const x=c.getContext("2d");const at=(i,j)=>Array.from(x.getImageData(Math.round(i*c.width/1080),Math.round(j*c.height/1080),1,1).data);return [at(60,60),at(110,60)];
    });
    assert.notDeepEqual(pixels[0],[255,0,0,255],"red part removed");
    assert.deepEqual(pixels[1],[0,0,255,255],"blue part stays in place");
    await page.getByRole("button",{name:"Annuler",exact:true}).click();
    await page.waitForTimeout(900); d=await doc();assert.equal(d.layers[0].crop,undefined);assert.equal(d.layers[0].src,src);
    await page.getByRole("button",{name:"Rétablir",exact:true}).click();
    await page.waitForTimeout(900);await page.reload();await page.locator(".ds-canvas canvas").first().waitFor();
    d=await doc();assert.equal(d.layers[0].crop.left,50);assert.equal(d.layers[0].src,src);
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
});

test("portable Canvix layers remain editable, selected replacement and true alpha matte are isolated", {skip,timeout:120_000},async()=>{
  const {page,ctx,errors}=await open(1280,800,false);
  try{
    const assets=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=16;c.height=16;const g=c.getContext("2d");const make=(color,x,w)=>{g.clearRect(0,0,16,16);g.fillStyle=color;g.fillRect(x,0,w,16);return c.toDataURL("image/png")};return {red:make("#ff0000",0,16),blue:make("#0000ff",8,8),green:make("#00ff00",8,8),matte:make("#ffffff",0,8)}});
    const graphic={schema:"ollobu.canvix.layers.v1",title:"Portable",width:64,height:32,background:"#ffffff",layers:[{id:"red",name:"Red",type:"image",x:0,y:0,width:16,height:16,src:assets.red},{id:"blue",name:"Blue",type:"image",x:24,y:0,width:16,height:16,src:assets.blue},{id:"title",name:"Titre",type:"text",x:0,y:20,width:60,height:10,fontSize:10,fill:"#000000",text:"Texte"}]};
    await page.locator('.ds-top input[type="file"]').setInputFiles({name:"portable.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(graphic))});
    await page.locator(".ds-layers .ds-name").filter({hasText:"Blue"}).waitFor();
    await page.waitForTimeout(900);
    const doc=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("sklubot.offline.v1.canvix.gallery")));
    let d=await doc();assert.deepEqual(d.layers.map(l=>l.id),["red","blue","title"]);const original=d;
    await page.locator(".ds-layers .ds-name").filter({hasText:"Blue"}).click();await page.getByRole("button",{name:"Style"}).click();
    await page.locator('.ds-magic input[accept="image/png,image/jpeg,image/webp"]').setInputFiles({name:"green.png",mimeType:"image/png",buffer:Buffer.from(assets.green.split(",")[1],"base64")});
    await page.waitForTimeout(900);d=await doc();assert.equal(d.layers[1].src,assets.green);assert.deepEqual(d.layers[0],original.layers[0]);assert.deepEqual(d.layers[2],original.layers[2]);
    // The alpha matte removes only the red image's right half. No other layer or source is recreated.
    await page.locator(".ds-tabs").getByRole("button",{name:/Calques/}).click();await page.locator(".ds-layers .ds-name").filter({hasText:"Red"}).click();await page.getByRole("button",{name:"Style"}).click();
    await page.locator('[data-testid="image-alpha-matte"] input[type="file"]').setInputFiles({name:"matte.png",mimeType:"image/png",buffer:Buffer.from(assets.matte.split(",")[1],"base64")});
    await page.waitForTimeout(900);d=await doc();assert.equal(d.layers[0].src,assets.red);assert.equal(d.layers[0].mask,assets.matte);assert.equal(d.layers[1].src,assets.green);
    const pixels=await page.locator(".ds-canvas canvas").first().evaluate(c=>{const x=c.getContext("2d"),at=(i,j)=>Array.from(x.getImageData(Math.round(i*c.width/64),Math.round(j*c.height/32),1,1).data);return [at(3,5),at(12,5),at(36,5)]});
    assert.deepEqual(pixels,[[255,0,0,255],[255,255,255,255],[0,255,0,255]]);
    await page.reload();await page.locator(".ds-canvas canvas").first().waitFor();d=await doc();assert.equal(d.layers[0].mask,assets.matte);assert.equal(d.layers[2].text,"Texte");assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
});

test("Canvix PDF uses explicit 300 dpi and existing 3mm bleed without changing pixels", {skip,timeout:120_000},async()=>{
 const {page,ctx,errors}=await open(1280,800,false);
 try{
   await page.getByLabel("Format de la page").selectOption("2551x3579");
   await page.locator(".ds-tool",{hasText:"Rectangle"}).click();
   await page.locator(".ds-nav").getByRole("button",{name:"Télécharger",exact:true}).click();
   await page.getByRole("radio",{name:/PDF/}).click();
   const opts=page.locator('[data-testid="pdf-print-options"]');
   assert.equal(await opts.getByLabel("Résolution d’impression (dpi)",{exact:true}).inputValue(),"300");
   assert.equal(await opts.getByLabel("Fond perdu déjà dessiné (par côté)",{exact:true}).inputValue(),"3");
   const [download]=await Promise.all([page.waitForEvent("download",{timeout:30000}),page.locator('[data-testid="design-export"]').getByRole("button",{name:"Télécharger",exact:true}).click()]);
   const pdf=readFileSync(await download.path()).toString("latin1");
   assert.match(pdf,/\/MediaBox \[0 0 612\.24 858\.96\]/);assert.match(pdf,/\/BleedBox \[0 0 612\.24 858\.96\]/);
   assert.match(pdf,/\/TrimBox \[8\.5039 8\.5039 603\.7361 850\.4561\]/);
   assert.match(pdf,/\/Width 2551 \/Height 3579 \/ColorSpace \/DeviceRGB/);
   assert.deepEqual(errors,[]);
 }finally{await ctx.close()}
});

test("Design group alignment, ungroup and undo persist as independent editable layers", {skip,timeout:120_000},async()=>{
 const {page,ctx,errors}=await open(1280,800,false);
 try{
 // Native JSON document from normal add actions; portable layer manifests only allow images and text.
 await page.locator('.ds-tool',{hasText:"Rectangle"}).click();
 await page.locator('.ds-tool',{hasText:"Ellipse"}).click();
 await page.locator(".ds-layers input[type=checkbox]").first().check();
 const compose=page.locator('[data-testid="design-composition"]');
 // Both layers must be active in the one native document.
 const checks=page.locator(".ds-layers input[type=checkbox]");
 if(await checks.nth(1).isChecked()===false) await checks.nth(1).check();
 if(await checks.nth(0).isChecked()===false) await checks.nth(0).check();
 await compose.getByRole("button",{name:"Grouper",exact:true}).click();
 await page.waitForTimeout(900);
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("sklubot.offline.v1.canvix.gallery")));
 let d=await read();assert.ok(d.layers[0].groupId);assert.equal(d.layers[0].groupId,d.layers[1].groupId);
 const dx=d.layers[1].x-d.layers[0].x,dy=d.layers[1].y-d.layers[0].y;
 await compose.getByLabel("Composition").selectOption("page");
 await compose.getByRole("button",{name:"Gauche",exact:true}).click();
 await page.waitForTimeout(900);d=await read();assert.equal(d.layers[1].x-d.layers[0].x,dx);assert.equal(d.layers[1].y-d.layers[0].y,dy);assert.equal(Math.min(d.layers[0].x,d.layers[1].x),0);
 await compose.getByRole("button",{name:"Dégrouper",exact:true}).click();
 await page.waitForTimeout(900);d=await read();assert.ok(d.layers.every(l=>!l.groupId));assert.deepEqual(errors,[]);
 await page.getByRole("button",{name:"Annuler",exact:true}).click();await page.waitForTimeout(900);d=await read();assert.equal(d.layers[0].groupId,d.layers[1].groupId);
 }finally{await ctx.close()}
});


test("Design local cutout previews are version-bound, preserve source and require explicit application", {skip,timeout:120_000},async()=>{
 let source,cutout,saved,requests=[],writes=0;
 const setup=async(page)=>{
  const assets=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=32;c.height=32;const g=c.getContext("2d");g.fillStyle="#ff0000";g.fillRect(0,0,32,32);const src=c.toDataURL();g.clearRect(16,0,16,32);return {src,out:c.toDataURL()}});
  source=assets.src;cutout=assets.out;
  saved={id:"cutout-project",title:"Détourage local",version:2,width:160,height:120,layers:2,updatedAt:1,doc:{schema:"sklubs.graphic.v1",revision:0,width:160,height:120,background:"#ffffff",layers:[{id:"photo",type:"image",name:"Photo",x:20,y:20,width:64,height:64,rotation:0,opacity:1,visible:true,locked:false,src:source},{id:"title",type:"text",name:"Titre",x:0,y:95,width:155,height:20,rotation:0,opacity:1,visible:true,locked:false,fill:"#000000",fontSize:12,text:"Inchangé"}]}};
  await page.route("**/api/designs**",async r=>{
   const u=new URL(r.request().url()),path=u.pathname,method=r.request().method();
   if(path==="/api/designs")return r.fulfill({json:{designs:u.searchParams.has("kind")?[]:[saved]}});
   if(path==="/api/designs/brand")return r.fulfill({json:{brand:{name:"",logo:null,colors:[],fonts:[]}}});
   if(path.endsWith("-cutout/status"))return r.fulfill({json:{configured:true,mode:path.includes("portrait")?"portrait":"object"}});
   if(path.endsWith("-cutout")){
    const request=r.request().postDataJSON();requests.push({path,request});
    assert.equal(request.baseVersion,saved.version);assert.equal(request.page,0);assert.equal(request.layerId,"photo");assert.equal(request.sourceHash,createHash("sha256").update(source).digest("hex"));
    return r.fulfill({json:{src:cutout,baseVersion:request.baseVersion,page:request.page,layerId:request.layerId,sourceHash:request.sourceHash,model:path.includes("portrait")?"modnet-portrait-v1":"sam2.1-hiera-tiny-point-box-v1"}});
   }
   if(path==="/api/designs/cutout-project"&&method==="PUT"){
    const body=r.request().postDataJSON();assert.equal(body.baseVersion,saved.version);writes++;saved={...saved,doc:body.doc,version:saved.version+1,title:body.title};return r.fulfill({json:{design:saved}});
   }
   if(path==="/api/designs/cutout-project")return r.fulfill({json:{design:saved}});
   return r.fulfill({status:404,json:{error:"fixture"}});
  });
 };
 const {page,ctx,errors}=await open(1280,800,false,"light",setup);
 try{
  await page.locator(".ds-layers .ds-name").filter({hasText:"Photo"}).click();await page.getByRole("button",{name:"Style",exact:true}).click();
  await page.getByRole("button",{name:"Détourer un portrait (local)",exact:true}).click();
  const preview=page.locator('[data-testid="portrait-preview"]');await preview.waitFor();assert.equal(writes,0);assert.equal(requests.length,1);
  await preview.getByRole("button",{name:"Appliquer le détourage"}).click();
  await page.waitForTimeout(1700);assert.equal(writes,1);assert.equal(saved.doc.layers[0].src,source);assert.ok(saved.doc.layers[0].mask);assert.equal(saved.doc.layers[1].text,"Inchangé");
  await page.getByRole("button",{name:"Détourer un objet (local)",exact:true}).click();
  const area=page.locator('[data-testid="object-box"] img');const b=await area.boundingBox();assert.ok(b);await page.mouse.move(b.x+b.width*.1,b.y+b.height*.1);await page.mouse.down();await page.mouse.move(b.x+b.width*.8,b.y+b.height*.8,{steps:5});await page.mouse.up();
  await page.getByRole("button",{name:"Calculer le détourage",exact:true}).click();await preview.waitFor();assert.equal(requests.length,2);assert.equal(writes,1);const box=requests[1].request.prompt.box;assert.ok(box[0]>=0&&box[0]<box[2]&&box[2]<=1&&box[1]>=0&&box[1]<box[3]&&box[3]<=1);
  await preview.getByRole("button",{name:"Appliquer le détourage"}).click();await page.waitForTimeout(1700);assert.equal(writes,2);assert.equal(saved.doc.layers[0].src,source);assert.equal(saved.doc.layers[1].text,"Inchangé");
  await page.locator(".ds-canvas canvas").first().click();await page.waitForTimeout(100);
  const pixels=await page.locator(".ds-canvas canvas").first().evaluate(c=>{const g=c.getContext("2d"),at=(x,y)=>Array.from(g.getImageData(Math.round(x*c.width/160),Math.round(y*c.height/120),1,1).data);return [at(30,40),at(70,40)]});assert.deepEqual(pixels,[[255,0,0,255],[255,255,255,255]]);assert.deepEqual(errors,[]);
 }finally{await ctx.close()}
});
