/** Actual App production bundle + real design HTTP/SQLite in a private local browser, not a component gallery. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {chromiumMissing,mustRun} from './require-env.js';
const dir=mkdtempSync(join(tmpdir(),'ollobu-design-route-app-'));
process.env.DATA_DIR=dir;process.env.DB_PATH=join(dir,'test.sqlite');process.env.SESSION_SECRET='design-route-app-fixture-secret-only';process.env.NO_SCHEDULER='1';process.env.SHELL_ENABLED='0';process.env.EMAIL_VERIFICATION='0';
const executable=process.env.SKLUBOT_CHROMIUM_EXECUTABLE;
const missing=executable?(existsSync(executable)?false:"Configured Chromium executable missing"):chromiumMissing();
test('Design canonical and legacy links: real App, native gallery/editor, save/reload/download, other account, legacy library', {skip:mustRun('browser',missing),timeout:180_000},async()=>{
 const {build,preview}=await import('vite');const {chromium}=await import('playwright');
 const {api}=await import('../src/routes.js');const {users,bots}=await import('../src/store.js');const {createSession,SESSION_COOKIE}=await import('../src/auth.js');
 const a=users.create('design-route-a@example.invalid','Design A','unused-hash','fr');const b=users.create('design-route-b@example.invalid','Design B','unused-hash','fr');
 const ta=createSession(a.id).token,tb=createSession(b.id).token;const botA=bots.create(a.id,{name:'Studio fixture A'});
 const {createDesign,listDesigns}=await import('../src/graphicdocs.js');const {createDoc}=await import('../src/clientshared/graphicdoc.js');
 const old=createDesign(a.id,{title:'Graphic original exact',doc:createDoc(800,600,'#ffffff')});
 createDesign(a.id,{title:'Graphic other',doc:createDoc(1080,1080,'#eeeeee')});
 const doc={v:1,width:800,height:600,pages:[{id:'p1',name:'Cover',background:'#ffffff',nodes:[]}]};
 const r=await api.request('/design/docs',{method:'POST',headers:{cookie:`${SESSION_COOKIE}=${ta}`,'content-type':'application/json'},body:JSON.stringify({title:'Route fixture A',studio:'graphic',systemId:'sklubot',doc})});
 assert.equal(r.status,200);const id=(await r.json()).design.id as string;
 const root=fileURLToPath(new URL('../../web/',import.meta.url));
 // The CI builds the production bundle before this suite. Serving it removes cold Vite dependency optimization/reload races
 // without bypassing the actual App, its lazy chunks, or any of the account and editor assertions. Local runs can build it.
 let outDir=join(root,'dist');
 if(!existsSync(join(outDir,'index.html'))){outDir=join(dir,'web-dist');await build({root,logLevel:'error',build:{outDir,emptyOutDir:true}});}
 const vite=await preview({root,configFile:false,logLevel:'error',build:{outDir},preview:{host:'127.0.0.1',port:0,strictPort:false}});
 const base=vite.resolvedUrls!.local[0];const downloadsPath=join(dir,"downloads");mkdirSync(downloadsPath,{recursive:true});
 const browser=await chromium.launch({downloadsPath,headless:true,...(executable?{executablePath:executable}:{}),args:['--disable-dev-shm-usage']});
 const exportedPngs=new Map<string,Buffer>();
 const setup=async(token:string)=>{
  const ctx=await browser.newContext({locale:'fr-FR',viewport:{width:1440,height:1000},acceptDownloads:true});
  await ctx.route('**/*',async rr=>{
   const u=new URL(rr.request().url());if(u.origin!==new URL(base).origin)return rr.abort();
   if(!u.pathname.startsWith('/api/'))return rr.continue();
   if(u.pathname==='/api/events')return rr.fulfill({contentType:'text/event-stream',body:''});
   const q=rr.request(), headers={...await q.allHeaders(),host:u.host,cookie:`${SESSION_COOKIE}=${token}`};
   const ans=await api.request(u.origin+u.pathname.replace(/^\/api/,'')+u.search,{method:q.method(),headers,...(q.postDataBuffer()?{body:new Uint8Array(q.postDataBuffer()!)}:{})});
   const bytes=Buffer.from(await ans.arrayBuffer());if(q.method()==="GET"&&u.pathname.endsWith("/export")&&u.searchParams.get("format")==="png"&&ans.status===200)exportedPngs.set(u.pathname,bytes);if(q.method()!=="GET" && u.pathname.includes("/design/"))console.log("fixture",q.method(),u.pathname,ans.status,bytes.toString("utf8").slice(0,200));return rr.fulfill({status:ans.status,headers:Object.fromEntries(ans.headers),body:bytes});
  });
  return ctx;
 };
 try {
  const ctx=await setup(ta);const p=await ctx.newPage();const pageErrors:string[]=[];const failedRequests:string[]=[];p.on('pageerror',e=>pageErrors.push(e.message));p.on('requestfailed',r=>failedRequests.push(`${r.method()} ${r.url()}: ${r.failure()?.errorText??'unknown'}`));
  await p.goto(base+'?studio=design');
  // The real lazy editor must be visible from the same immutable bundle served in production.
  await p.locator('.ds-native-shell .ds-studio').first().waitFor({timeout:60_000}).catch(async e=>{console.log('design boot fixture',p.url(),pageErrors,failedRequests.slice(-20),await p.locator('body').innerText().catch(()=>''));throw e;});
  assert.equal(await p.locator('.ds-native-shell .ds-studio').count(),8);assert.match(p.url(),/\?view=design$/);assert.equal(await p.locator('.ds-modal').count(),0);
  await p.locator('.ds-doc-open').filter({hasText:'Route fixture A'}).click();await p.locator('#ds-title').waitFor();
  assert.equal(new URL(p.url()).searchParams.get('design'),id);await p.locator('#ds-title').fill('Route persisted');
  await p.locator('.ds-native-shell .ds-tool').filter({hasText:'Rectangle'}).click();await p.locator('.ds-native-shell .ds-tool').filter({hasText:'Texte'}).click();assert.equal(await p.locator('.ds-native-shell .ds-layers li').count(),2);
  await p.locator('.fin-dest-row[data-dest="home"]').click({trial:true}); // real navigation affordance, without losing the draft
  p.once('dialog',d=>void d.dismiss());await p.locator('.fin-dest-row[data-dest="home"]').click();
  assert.equal(await p.locator('#ds-title').inputValue(),'Route persisted');
  await p.locator('.ds-topbar-actions button').filter({hasText:/Enregistrer|Save/}).click();
  await p.locator('.ds-topbar-meta').getByText("v2",{exact:true}).waitFor({timeout:8000}).catch(async e=>{console.log('editor meta',await p.locator('.ds-topbar-meta').innerText(),'editor alert',await p.locator('[role=alert]').allTextContents());throw e;});
  await p.reload();await p.locator('#ds-title').waitFor();assert.equal(await p.locator('#ds-title').inputValue(),'Route persisted');assert.equal(new URL(p.url()).searchParams.get('design'),id);assert.equal(await p.locator('.ds-native-shell .ds-layers li').count(),2);
  await p.locator('.ds-tab').filter({hasText:/Export/}).click();
  const [dl,response]=await Promise.all([p.waitForEvent('download'),p.waitForResponse(r=>new URL(r.url()).pathname===`/api/design/docs/${id}/export`&&new URL(r.url()).searchParams.get('format')==='png'),p.locator('.ds-exports button').filter({hasText:/^PNG$/}).click()]);
  assert.equal(response.status(),200);assert.equal(response.headers()['content-type'],'image/png');assert.match(response.headers()['x-design-check']??'',/png 800x600/);
  const expected=exportedPngs.get(`/api/design/docs/${id}/export`);assert.ok(expected,"fixture received server PNG bytes");assert.equal(expected.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const failure=await dl.failure();assert.equal(failure,null,`PNG response valid (${expected.length} bytes), browser download failed: ${failure}`);
  assert.deepEqual(readFileSync((await dl.path())!),expected,'download must contain exactly the verified PNG from the server');
  await p.getByRole('button',{name:'Utiliser dans Studio Vidéo'}).click();await p.locator('[data-testid="design-video-seed"]').waitFor();
  assert.match(await p.locator('[data-testid="design-video-seed"]').innerText(),/Route persisted/);
  assert.equal(await p.locator('.xfield-video-modal select').first().isDisabled(),true);
  assert.equal(await p.locator('.xfield-video-modal .studio-form input').first().inputValue(),'Route persisted');
  // Closing before Create must leave the saved design and existing Video projects untouched.
  await p.keyboard.press('Escape');await p.locator('.xfield-video-modal').waitFor({state:'detached'});
  assert.equal(await p.locator('#ds-title').inputValue(),'Route persisted');
  const socialLabel=p.locator('.ds-exports').locator('..').getByRole('button',{name:/PNG/}).last();await socialLabel.click();await p.locator('.sx-composer').waitFor();
  await p.locator('.sx-composer img[src*="/api/social/"]').first().waitFor();
  p.once('dialog',d=>void d.accept());await p.locator('.sx-composer button[aria-label]').first().click();await p.locator('.sx-composer').waitFor({state:'detached'});
  await p.locator('.fin-dest-row[data-tool=design]').click();await p.locator('.ds-doc-open').filter({hasText:'Route persisted'}).click();await p.locator('#ds-title').waitFor();
  await p.locator('.ds-topbar > button').first().click();await p.locator('#ds-previous-h').waitFor();
  await p.locator('.ds-doc-open').filter({hasText:'Graphic original exact'}).click();await p.locator('.ds-modal canvas').first().waitFor();
  assert.equal(await p.locator('.ds-modal .ds-title').inputValue(),'Graphic original exact');assert.equal(new URL(p.url()).searchParams.get('design'),old.id);
  assert.equal(listDesigns(a.id).length,2);
  await p.reload();await p.locator('.ds-modal canvas').first().waitFor();assert.equal(await p.locator('.ds-modal .ds-title').inputValue(),'Graphic original exact');
  await p.keyboard.press('Escape');await p.locator('.ds-modal').waitFor({state:'detached'});assert.equal(await p.locator('.ds-native-shell .ds-studio').count(),8);
  await p.locator('.ds-hero-cta').click();await p.locator('.ds-dialog input[value="blank-0"]').check({force:true});
  await p.locator('.ds-dialog input[type=text],.ds-dialog input:not([type])').first().fill('Advanced from common chooser');
  await p.locator('.ds-dialog button').filter({hasText:'Créer avec calques avancés'}).click();await p.locator('.ds-modal canvas').first().waitFor();
  assert.equal(await p.locator('.ds-modal .ds-title').inputValue(),'Advanced from common chooser');assert.equal(listDesigns(a.id).length,3);
  const advanced=listDesigns(a.id).find(x=>x.title==='Advanced from common chooser')!;await p.locator('.ds-modal .ds-tool[aria-label=Rectangle]').click();await p.locator('.ds-modal .ds-tool[aria-label=Texte]').click();
  await p.waitForTimeout(2000);await p.locator('.ds-modal .ds-chip.ok').waitFor({timeout:15000});assert.equal(listDesigns(a.id).find(x=>x.id===advanced.id)?.layers,2);
  await p.reload();await p.locator('.ds-modal canvas').first().waitFor();assert.equal(await p.locator('.ds-modal .ds-layers li').count(),2);
  assert.deepEqual(pageErrors,[]);await ctx.close();
  const other=await setup(tb);const q=await other.newPage();await q.goto(base+'?view=design&design='+id);
  await q.locator('.ds-native-shell [role=alert]').waitFor();assert.equal(await q.locator('#ds-title').count(),0);
  await q.locator('.ds-loading button').click();await q.locator('.ds-native-shell .ds-studio').first().waitFor();assert.equal(await q.locator('.ds-doc-open').count(),0);
  await q.goto(base+'?view=design&design='+old.id);await q.locator('.ds-modal [role=alert]').waitFor();assert.equal(await q.locator('.ds-modal canvas').count(),0);assert.equal(listDesigns(b.id).length,0);await other.close();
 }finally{await browser.close();await vite.close();}
});
