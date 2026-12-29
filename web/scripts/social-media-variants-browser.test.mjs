import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mustRun } from './require-env.mjs';
let chromium;try{({chromium}=await import('playwright'))}catch{}
const caps={text:true,image:true,video:true,carousel:true,link:true,firstComment:true,nativeSchedule:false,delete:true,metrics:false,maxChars:280,counting:'graphemes',maxMedia:4};
const network=(id,label,c=caps)=>({id,label,auth:'oauth2',caps:c,api:{base:'https://example.invalid',version:'fixture',docs:[]},scopes:[],pkce:true,appFields:[],connectFields:[],can:{status:true,remove:true,metrics:false,reconcile:true},rate:{perDay:1,minGapMs:1000},note:null,guide:'',appConfigured:true,appShared:true,appKeys:{}});
const account=(id,network,handle)=>({id,network,externalId:id,handle,displayName:handle,scopes:[],meta:{},status:'connected',lastError:null,expiresAt:null});
const accounts=[account('account-x','x','fixture-x'),account('account-li','linkedin','fixture-li')];
const media=(id,name)=>({id,name,kind:'image',mime:'image/png',bytes:120,source:'library',url:`/api/social/media/${id}/file`});
const files=[media('common','common.png'),media('specific','specific.png')];
const library=files.map(f=>({botId:'fixture-bot',botName:'Fixture',path:`uploads/${f.name}`,name:f.name,size:f.bytes,mime:f.mime,kind:f.kind,modifiedAt:0}));
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#88aabb"/></svg>';

test('Social Studio media: customize only a real account, preserve inherited and explicit empty through save/reopen, then reset inheritance',{skip:mustRun('SKLUBOT_REQUIRE_BROWSER',!chromium&&'Playwright missing'),timeout:150000},async t=>{
 const {createServer}=await import('vite');const server=await createServer({root:new URL('../',import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:'error'});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.SKLU_CHROMIUM_EXECUTABLE||undefined});t.after(()=>browser.close());
 const page=await browser.newPage({locale:'fr-FR',viewport:{width:1440,height:1000}});const errors=[],saves=[],posts=[];page.on('pageerror',e=>errors.push(e.message));
 const overview={remoteEnabled:true,agentToolsEnabled:false,stats:{scheduled:0,awaiting:0,accounts:2,needsReauth:0,publishedWeek:0,failed:0},networks:[network('x','X'),network('linkedin','LinkedIn')],accounts,telegramBots:[],sandbox:false,redirectUri:''};
 const enrich=(refs)=>refs.map(ref=>({...files.find(f=>f.id===ref.id),alt:ref.alt}));
 const makePost=(body,revision)=>({id:'draft-media',revision,title:body.title??'',text:body.text??'',link:body.link??'',firstComment:body.firstComment??'',media:enrich(body.media??[]),campaignId:null,scheduledAt:null,createdBy:'user',createdAt:Date.now(),updatedAt:Date.now(),status:'draft',deliveries:(body.accounts??[]).map(accountId=>{
   const a=accounts.find(a=>a.id===accountId),v={...(body.variants?.[accountId]??{})};if(v.media!==undefined)v.media=enrich(v.media);
   return {accountId,network:a.network,handle:a.handle,variant:v,contentHash:'fixture',status:'draft',externalId:null,externalUrl:null,remoteStatus:null,attempts:0,nextTryAt:null,lastError:null,publishedAt:null,verifiedAt:null,approval:null,issues:[],metrics:null};
 })});
 await page.route('**/api/**',async r=>{const path=new URL(r.request().url()).pathname,method=r.request().method();
  if(path==='/api/social/overview')return r.fulfill({json:overview});
  if(path==='/api/social/posts'&&method==='GET')return r.fulfill({json:{posts}});
  if(path==='/api/social/campaigns')return r.fulfill({json:{campaigns:[]}});
  if(path.includes('/social/signatures'))return r.fulfill({json:{signatures:[]}});
  if(path==='/api/social/library')return r.fulfill({json:{files:library}});
  if(path.includes('/files/view')||path.endsWith('/file'))return r.fulfill({contentType:'image/svg+xml',body:svg});
  if(path==='/api/social/media'&&method==='POST'){const body=r.request().postDataJSON();return r.fulfill({json:{media:files.find(f=>body.path===`uploads/${f.name}`)}})}
  if((path==='/api/social/posts'&&method==='POST')||(path==='/api/social/posts/draft-media'&&method==='PUT')){const body=r.request().postDataJSON();saves.push(body);const post=makePost(body,saves.length);posts[0]=post;return r.fulfill({json:{post}})}
  return r.fulfill({status:404,json:{error:'fixture'}});
 });
 const url=server.resolvedUrls.local[0]+'social-media-test.html?tab=calendar';
 const body=await server.transformIndexHtml('/social-media-test.html',`<!doctype html><html lang="fr"><body><div id="root"></div><script type="module">
 import React from "react";import {createRoot} from "react-dom/client";import {SocialStudio} from "/src/components/SocialStudio.tsx";import {setLocale} from "/src/i18n/index.ts";import {useStore} from "/src/store.ts";
 import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/panels.css";
 await setLocale("fr");useStore.setState({user:{id:"fixture-owner"}});createRoot(document.getElementById("root")).render(React.createElement(SocialStudio));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:'text/html',body}));await page.goto(url);await page.getByRole('button',{name:'Nouvelle publication',exact:true}).click();
 const modal=page.getByRole('dialog');await modal.waitFor();await modal.locator('textarea.sx-text').fill('Médias de démonstration');
 const add=async(name)=>{await modal.getByRole('button',{name:'Ajouter depuis la bibliothèque',exact:true}).click();await modal.getByRole('button',{name:new RegExp(name.replace('.','\\.'))}).click();await modal.locator('.sx-picker').waitFor({state:'hidden'});};
 const select=async(label)=>await modal.getByRole('tab',{name:new RegExp(`^${label}(?:\\s|$)`)}).click();
 const save=async()=>{const btn=modal.getByRole('button',{name:'Enregistrer le brouillon',exact:true});const pending=page.waitForResponse(r=>new URL(r.url()).pathname.match(/^\/api\/social\/posts(?:\/draft-media)?$/)&&['POST','PUT'].includes(r.request().method()));await btn.click();assert.equal((await pending).status(),200);await page.waitForFunction(()=>[...document.querySelectorAll('.sx-composer-actions button')].some(b=>b.textContent.trim()==='Enregistrer le brouillon'&&b.disabled)&&!document.querySelector('.sx-picker'));await page.getByText('Brouillon enregistré.',{exact:false}).first().waitFor();};
 // A fake preview does not expose a per-account customization tab.
 assert.equal(await modal.getByRole('button',{name:'Personnaliser les médias'}).count(),0);
 await modal.locator('.sx-account-choice').filter({hasText:'fixture-x'}).locator('input').check();await modal.locator('.sx-account-choice').filter({hasText:'fixture-li'}).locator('input').check();
 await add('common.png');
 const xPreview=modal.locator('.sx-preview-x .sx-preview-media img'),liPreview=modal.locator('.sx-preview-linkedin .sx-preview-media img');
 await xPreview.waitFor();assert.equal(await xPreview.getAttribute('src'),'/api/social/media/common/file');assert.equal(await liPreview.getAttribute('src'),'/api/social/media/common/file');
 await select('X');await modal.getByRole('button',{name:'Personnaliser les médias'}).click();await modal.getByRole('tab',{name:/^X.*Personnalisés/}).waitFor();await modal.getByRole('button',{name:'Retirer « common.png »'}).click();await modal.getByText('Ce compte ne recevra aucun média',{exact:false}).waitFor();assert.equal(await xPreview.count(),0);assert.equal(await liPreview.getAttribute('src'),'/api/social/media/common/file');
 await save();assert.deepEqual(saves[0].variants['account-x'].media,[]);assert.ok(!('media' in saves[0].variants['account-li']));assert.deepEqual(saves[0].media,[{id:'common',alt:''}]);
 await modal.getByRole('button',{name:'Fermer',exact:true}).first().click();await page.locator('.sx-draft').filter({hasText:'Médias de démonstration'}).click();await select('X');await modal.getByText('Ce compte ne recevra aucun média',{exact:false}).waitFor();await add('specific.png');await modal.getByLabel('Texte alternatif de « specific.png »').fill('Version X');
 assert.equal(await xPreview.getAttribute('src'),'/api/social/media/specific/file');assert.equal(await xPreview.getAttribute('alt'),'Version X');assert.equal(await liPreview.getAttribute('src'),'/api/social/media/common/file');
 await save();assert.deepEqual(saves[1].variants['account-x'].media,[{id:'specific',alt:'Version X'}]);assert.equal(saves[1].expectedRevision,1);
 await modal.getByRole('button',{name:'Fermer',exact:true}).first().click();await page.locator('.sx-draft').filter({hasText:'Médias de démonstration'}).click();await select('X');assert.equal(await modal.getByLabel('Texte alternatif de « specific.png »').inputValue(),'Version X');
 await modal.getByRole('button',{name:'Reprendre les médias communs'}).click();assert.equal(await xPreview.getAttribute('src'),'/api/social/media/common/file');await save();assert.ok(!('media' in saves[2].variants['account-x']));assert.deepEqual(saves[2].media,[{id:'common',alt:''}]);assert.equal(posts.length,1);assert.deepEqual(errors,[]);
});
