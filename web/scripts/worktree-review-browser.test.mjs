import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { browserWhy, mustRun } from "./require-env.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("worktree review shows committed and local changes distinctly, only names for untracked, local comments and unavailable review", { skip:mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout:120000 }, async context => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "ollobu-worktree-review-"));
  let vite, browser;
  context.after(async()=>{ await browser?.close(); await vite?.close(); await rm(cacheDir,{recursive:true,force:true}); });
  const entry="/worktree-review-test.mjs";
  vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
    name:"worktree-review-test", enforce:"pre",
    resolveId(id){if(id===entry)return `\0${entry}`;},
    load(id){if(id!==`\0${entry}`)return; return `
      import React from "react"; import {createRoot} from "react-dom/client";
      import {BotWorktrees} from "/src/components/BotWorktrees.tsx"; import {setLocale} from "/src/i18n/index.ts";
      import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/panels.css";
      await setLocale("fr"); createRoot(document.getElementById("root")).render(React.createElement(BotWorktrees,{bot:{id:"fixture-bot",name:"Fixture"}}));
    `;},
    configureServer(v){v.middlewares.use("/__worktree_review",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await v.transformIndexHtml("/__worktree_review",`<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="root"></main><script type="module" src="${entry}"></script></body></html>`));});}
  }]});
  await vite.listen(); browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:"fr-FR"});
  const requests=[], errors=[]; let omitReview=false, annotation;
  page.on("pageerror",e=>errors.push(e.message));
  const local="--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+local-marker\n";
  const review={baseSha:"1".repeat(40),headSha:"2".repeat(40),targetSha:"3".repeat(40),stat:"2 files",diff:"+committed-marker\n+local-marker\n",truncated:true,untracked:["pending.txt"],untrackedTruncated:true};
  await page.route("**/api/**",async route=>{
    const r=route.request(), url=new URL(r.url()), p=url.pathname; requests.push([r.method(),p]);
    if(p.endsWith("/worktrees"))return route.fulfill({json:{worktrees:[{name:"test",branch:"test",folder:"project",path:"developer-workspaces/project-test",main:false}]}});
    if(p.endsWith("/worktrees/test/diff"))return route.fulfill({json:{diff:{name:"project-test",branch:"test",stat:"1 file",diff:local,truncated:false,dirty:true,...(!omitReview?{review}: {})}}});
    if(p.endsWith("/annotations")){
      if(r.method()==="POST"){annotation=r.postDataJSON();return route.fulfill({json:{annotations:[{...annotation,id:"a",authorId:"fixture",createdAt:1,resolvedAt:null}]}});}
      return route.fulfill({json:{annotations:[]}});
    }
    return route.fulfill({status:404,json:{error:"Unexpected fixture route"}});
  });
  try {
    await page.goto(vite.resolvedUrls.local[0]+"__worktree_review");
    await page.getByLabel("Dossier du projet").fill("project");
    await page.getByRole("button",{name:"Afficher",exact:true}).click();
    await page.getByRole("button",{name:"Diff",exact:true}).click();
    const branch=page.getByRole("region",{name:"Diff de branche",exact:true});
    await branch.waitFor();
    assert.match(await branch.textContent(),/committed-marker/);
    assert.match(await branch.textContent(),/111111111111/);
    assert.match(await branch.textContent(),/222222222222/);
    assert.match(await branch.textContent(),/333333333333/);
    assert.match(await branch.textContent(),/Diff tronqué/);
    assert.equal(await branch.getByRole("button").count(),0,"branch review cannot claim version-stable annotations");
    const files=page.getByRole("region",{name:"Fichiers non suivis",exact:true});
    await files.waitFor(); assert.match(await files.textContent(),/pending.txt/); assert.match(await files.textContent(),/Liste tronquée/);
    await page.getByRole("button",{name:"Modifications locales",exact:true}).click();
    await branch.waitFor({state:"hidden"});
    assert.equal(await page.getByText("+committed-marker",{exact:true}).count(),0);
    await page.getByRole("button",{name:"+local-marker",exact:true}).click();
    await page.getByLabel("Épingler sur la ligne 1").fill("Commentaire local");
    await page.getByRole("button",{name:"Épingler",exact:true}).click();
    await page.getByText(/Commentaire local/).last().waitFor();
    assert.deepEqual(annotation,{targetKind:"file",targetRef:"developer-workspaces/project-test/a.txt",anchor:"line 1",body:"Commentaire local"});
    omitReview=true;
    await page.getByRole("button",{name:"Diff",exact:true}).click();
    await page.getByText("Revue de branche indisponible. Seules les modifications locales sont affichées.",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Diff de branche",exact:true}).count(),0);
    assert.equal(await files.count(),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests.filter(([method])=>method!=="GET"),[["POST","/api/bots/fixture-bot/annotations"]]);
  } finally { await page.close(); }
});
