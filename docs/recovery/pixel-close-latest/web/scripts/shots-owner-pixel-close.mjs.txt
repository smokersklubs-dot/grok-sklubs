// Real Claude UI in the existing dev-only fixture gallery. These captures are NOT production or pixel acceptance.
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
const out=resolve(process.argv[2]??join(root,"../artifacts/owner-ui"));
mkdirSync(out,{recursive:true});
const server=await createServer({root,configFile:join(root,"vite.config.ts"),logLevel:"error",server:{port:0,strictPort:false,hmr:false}});
await server.listen();
const base=server.resolvedUrls?.local?.[0]??"http://localhost:"+server.config.server.port+"/";
const browser=await chromium.launch();
const screens=[
 ["01-accueil","view=home",".home-view"],
 ["02-applications","view=apps",".owner-app-grid .app-card"],
 ["03-connaissances","view=knowledge",".owner-memory-notes .owner-note-row"],
 ["04-missions","view=missions",".owner-missions-grid .mission-card"],
 ["05-agents","view=agents",".owner-agents-grid .team-card"],
 ["06-atelier","view=creations&creation=demo_cre_site",".owner-browser .atelier-frame"],
];
const report={mode:"dev_fixture_real_components",commit:process.env.GITHUB_SHA??null,viewport:[1320,826],deviceScaleFactor:1,browser:browser.version(),locale:"fr-FR",pixelQualification:"not_checked",screens:[]};
try{
 const ctx=await browser.newContext({viewport:{width:1320,height:826},deviceScaleFactor:1,locale:"fr-FR",timezoneId:"Europe/Paris",colorScheme:"light",reducedMotion:"reduce"});
 for(const [name,q,selector] of screens){
  const page=await ctx.newPage();const errors=[];const failures=[];page.on("pageerror",e=>errors.push(e.message));
  try{
   await page.clock.setFixedTime(new Date("2024-12-12T12:00:00+01:00"));
   await page.goto(base+"?dev=gallery&embed=1&section=app&lang=fr&theme=light&"+q,{waitUntil:"networkidle"});
   await page.waitForSelector(selector,{timeout:15000});
   await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:join(out,name+".png"),animations:"disabled",scale:"css"});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   if(overflow>1)failures.push("horizontal overflow "+overflow);
   if(name==="02-applications"){await page.locator(".owner-filter").nth(1).click();if(await page.locator(".owner-filter").nth(1).getAttribute("aria-pressed")!=="true")throw Error("capability filter");}
   if(name==="03-connaissances"){await page.locator(".owner-memory-select").last().click();await page.waitForSelector(".owner-memory-preview");}
   if(name==="04-missions"){await page.locator(".owner-kpis button").nth(1).click();await page.waitForSelector(".work-groups button.is-active");}
   if(name==="05-agents"){await page.locator(".team-card-details summary").first().click();if(await page.locator(".team-card-details").first().getAttribute("open")===null)throw Error("agent details");}
   if(name==="06-atelier"){await page.locator(".owner-browser-bar button").nth(2).click();await page.waitForSelector(".owner-browser-viewport.is-mobile");await page.locator(".atelier-tab").nth(2).click();await page.waitForSelector(".version-list");}
  }catch(e){failures.push(String(e));try{await page.screenshot({path:join(out,name+"-failure.png"),animations:"disabled",scale:"css"});}catch{}}
  report.screens.push({screen:name,route:q,errors,failures,passed:!errors.length&&!failures.length});await page.close();
 }
 await ctx.close();
}finally{await browser.close();await server.close();writeFileSync(join(out,"capture-report.json"),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
if(report.screens.some(s=>!s.passed)||report.screens.length!==screens.length)process.exitCode=1;
