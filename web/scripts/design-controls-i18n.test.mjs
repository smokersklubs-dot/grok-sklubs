import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
let browser=null,server=null,base="",why="",cacheDir;
try {const {chromium}=await import("playwright");browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});}catch(e){why=String(e.message).split("\n")[0];}
const skip=browser?false:mustRun("SKLUBOT_REQUIRE_BROWSER",why);
before(async()=>{if(skip)return;const {createServer}=await import("vite");cacheDir=mkdtempSync(join(tmpdir(),"ollobu-design-i18n-cache-"));server=await createServer({root,cacheDir,logLevel:"error",server:{port:0,strictPort:false}});await server.listen();base=server.resolvedUrls.local[0];});
after(async()=>{await browser?.close();await server?.close();if(cacheDir)rmSync(cacheDir,{recursive:true,force:true});});
const html=`<!doctype html><html><body><div id="root"></div><script type="module">
import React from "react";import {createRoot} from "react-dom/client";
import {CompositionControls,GradientBlendControls} from "/src/components/CompositionControls.tsx";
import {TypographyControls} from "/src/components/TypographyControls.tsx";
import {DesignExport} from "/src/components/DesignScreens.tsx";
import {useDesignControlText} from "/src/lib/designControlText.ts";
import {localeReady,setLocale} from "/src/i18n/index.ts";
await localeReady;window.fixtureSwitch=setLocale;
const e=React.createElement,record=x=>window.record=x;
function CutoutLabels(){const l=useDesignControlText();return e('p',{'data-testid':'cutout-label'},l.mask+' · '+l.portraitTitle+' · '+l.objectTitle);}
createRoot(document.getElementById('root')).render(e(React.Fragment,null,e(CompositionControls,{count:3,units:3,grouped:true,disabled:false,onCompose:record,onGroup:()=>{},onUngroup:()=>{}}),e(GradientBlendControls,{layer:{type:'rect'},disabled:false,onChange:record}),e(TypographyControls,{onChange:record}),e(DesignExport,{pages:1,current:0,dimensions:[{width:800,height:600}],hasAnim:false,busy:false,onExport:record}),e(CutoutLabels)));
</script></body></html>`;
const samples=[
 ["fr","Composition","Gauche","Mode de fusion","Typographie","Résolution d’impression (dpi)","Masque de détourage"],
 ["en","Composition","Left","Blend mode","Typography","Print resolution (dpi)","Background mask"],
 ["zh","布局","左对齐","混合模式","字体排版","打印分辨率 (dpi)","透明蒙版"],
 ["es","Composición","Izquierda","Modo de fusión","Tipografía","Resolución de impresión (dpi)","Máscara de recorte"],
 ["de","Komposition","Links","Mischmodus","Typografie","Druckauflösung (dpi)","Freistellmaske"],
 ["it","Composizione","Sinistra","Metodo di fusione","Tipografia","Risoluzione di stampa (dpi)","Maschera di ritaglio"],
 ["pt","Composição","Esquerda","Modo de mesclagem","Tipografia","Resolução de impressão (dpi)","Máscara de recorte"],
 ["ja","レイアウト","左揃え","描画モード","文字組み","印刷解像度（dpi）","切り抜きマスク"],
 ["ar","تكوين","محاذاة لليسار","وضع المزج","تنسيق الخط","دقة الطباعة (dpi)","قناع العزل"],
 ["hi","संयोजन","बाएँ संरेखित करें","मिश्रण मोड","टाइपोग्राफ़ी","प्रिंट रिज़ॉल्यूशन (dpi)","कटआउट मास्क"]
];
test("Design controls switch all ten localized dictionaries and retain the same actual composition command",{skip,timeout:120_000},async()=>{
 const ctx=await browser.newContext({locale:"fr-FR"});try{const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});page.on("requestfailed",r=>errors.push(r.url()+": "+r.failure()?.errorText));const path=`${base}design-i18n-fixture.html`;const body=await server.transformIndexHtml("/design-i18n-fixture.html",html);await page.route(path,r=>r.fulfill({contentType:"text/html",body}));await page.goto(path);await page.getByTestId("design-composition").waitFor({timeout:15000}).catch(e=>{throw Error(`${e.message}\n${errors.join("\n")}`)});await page.getByTestId("design-export").getByRole("radio",{name:/^PDF/}).click();
  for(const [locale,composition,left,blend,typography,dpi,mask] of samples){
   await page.evaluate(l=>window.fixtureSwitch(l),locale);const comp=page.getByTestId("design-composition");await comp.getByRole("button",{name:left,exact:true}).waitFor();assert.equal(await comp.getAttribute("aria-label"),composition);await comp.getByRole("button",{name:left,exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.record),{kind:"align",axis:"x",edge:"start",relativeTo:"selection"});
   await page.getByTestId("design-gradient-blend").getByLabel(blend,{exact:true}).waitFor();assert.equal(await page.getByTestId("design-typography").getAttribute("aria-label"),typography);await page.getByTestId("pdf-print-options").getByLabel(dpi,{exact:true}).waitFor();assert.ok((await page.getByTestId("cutout-label").textContent()).includes(mask));
  }assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
});
