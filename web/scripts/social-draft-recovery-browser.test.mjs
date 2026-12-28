import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mustRun } from './require-env.mjs';
let chromium;try{({chromium}=await import('playwright'))}catch{}
const caps={text:true,image:true,video:true,carousel:true,link:true,firstComment:true,nativeSchedule:false,delete:true,metrics:false,maxChars:280,counting:'graphemes',maxMedia:4};
const network={id:'x',label:'X',auth:'oauth2',caps,api:{base:'https://example.invalid',version:'fixture',docs:[]},scopes:[],pkce:true,appFields:[],connectFields:[],can:{status:true,remove:true,metrics:false,reconcile:true},rate:{perDay:1,minGapMs:1000},note:null,guide:'',appConfigured:true,appShared:true,appKeys:{}};
const account={id:'account-a',network:'x',externalId:'a',handle:'fixture-a',displayName:'Fixture A',scopes:[],meta:{},status:'connected',lastError:null,expiresAt:null};
async function fixture(t,remoteEnabled){
 const {createServer}=await import('vite');const server=await createServer({root:new URL('../',import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:'error'});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.SKLU_CHROMIUM_EXECUTABLE||undefined});t.after(()=>browser.close());
 const page=await browser.newPage({locale:'fr-FR',timezoneId:'America/Toronto',viewport:{width:1440,height:900}});const errors=[],requests=[],posts=[];page.on('pageerror',e=>errors.push(e.message));
 let approvalAttempts=0;
 const stats={scheduled:0,awaiting:0,accounts:remoteEnabled?1:0,needsReauth:0,publishedWeek:0,failed:0};const overview={remoteEnabled,agentToolsEnabled:false,stats,networks:[network],accounts:remoteEnabled?[account]:[],telegramBots:[],sandbox:false,redirectUri:''};
 const makePost=(body,id='draft-1',revision=1)=>({id,revision,title:body.title??'',text:body.text??'',link:body.link??'',firstComment:body.firstComment??'',media:[],campaignId:null,scheduledAt:body.scheduledAt??null,createdBy:'user',createdAt:Date.now(),updatedAt:Date.now(),status:'draft',deliveries:(body.accounts??[]).map(accountId=>({accountId,network:'x',handle:account.handle,variant:body.variants?.[accountId]??{},contentHash:'test-hash',status:'draft',externalId:null,externalUrl:null,remoteStatus:null,attempts:0,nextTryAt:null,lastError:null,publishedAt:null,verifiedAt:null,approval:null,issues:[],metrics:null}))});
 await page.route('**/api/**',async r=>{const path=new URL(r.request().url()).pathname,method=r.request().method();
  if(path==='/api/social/overview')return r.fulfill({json:overview});
  if(path==='/api/social/posts'&&method==='GET')return r.fulfill({json:{posts}});
  if(path==='/api/social/campaigns')return r.fulfill({json:{campaigns:[]}});
  if(path.includes('/social/signatures'))return r.fulfill({json:{signatures:[]}});
  if(path==='/api/social/posts'&&method==='POST'){const body=r.request().postDataJSON();requests.push({path,method,body});const post=makePost(body);posts.push(post);return r.fulfill({json:{post}})}
  if(path==='/api/social/posts/draft-1/request-approval'&&method==='POST'){requests.push({path,method});if(++approvalAttempts===1)return r.fulfill({status:409,json:{error:'Validation temporairement indisponible'}});const post={...posts[0],status:'awaiting_approval',deliveries:posts[0].deliveries.map(d=>({...d,status:'awaiting_approval'}))};posts[0]=post;return r.fulfill({json:{post}})}
  return r.fulfill({status:404,json:{error:'fixture'}});
 });
 const base=server.resolvedUrls.local[0],url=base+'social-recovery-test.html?tab='+(!remoteEnabled?'accounts':'calendar');
 const body=await server.transformIndexHtml('/social-recovery-test.html',`<!doctype html><html lang="fr"><body><div id="root"></div><script type="module">
 import React from "react";import {createRoot} from "react-dom/client";import {SocialStudio} from "/src/components/SocialStudio.tsx";import {setLocale} from "/src/i18n/index.ts";import {useStore} from "/src/store.ts";
 import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/panels.css";
 await setLocale("fr");useStore.setState({user:{id:"fixture-owner"}});createRoot(document.getElementById("root")).render(React.createElement(SocialStudio));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:'text/html',body}));await page.goto(url);return {page,requests,posts,errors};
}
const opts={skip:mustRun('SKLUBOT_REQUIRE_BROWSER',!chromium&&'Playwright missing'),timeout:150000};
test('Social Studio local mode: honest readiness, editable draft with Paris zone, DST rejection and no publication',opts,async t=>{
 const {page,requests,posts,errors}=await fixture(t,false);
 await page.getByText('Connexion indisponible',{exact:true}).waitFor();assert.equal(await page.locator('.sx-net-toggle').count(),0,'no inert connect button');
 await page.getByRole('button',{name:'Nouvelle publication',exact:true}).click();const modal=page.getByRole('dialog');await modal.waitFor();
 await modal.locator('textarea.sx-text').fill('Brouillon test');
 await modal.getByLabel('Fuseau horaire').selectOption('Europe/Paris');
 const field=modal.locator('input[type=datetime-local]');await field.fill('2027-03-28T02:30');await modal.getByRole('alert').filter({hasText:'Cette heure n’existe pas'}).waitFor();
 const save=modal.getByRole('button',{name:'Enregistrer le brouillon',exact:true});assert.equal(await save.isDisabled(),true);
 await field.fill('2027-03-28T03:30');await save.click();await page.getByText('Brouillon enregistré',{exact:false}).first().waitFor();
 assert.equal(posts.length,1);assert.equal(requests[0].body.scheduledAt,'2027-03-28T01:30:00.000Z');assert.deepEqual(requests[0].body.accounts,[]);assert.equal(await modal.getByRole('button',{name:/Demander la validation/}).count(),0);assert.deepEqual(errors,[]);
});
test('Social Studio multi-step approval retry reuses saved draft ID after second request fails',opts,async t=>{
 const {page,requests,posts,errors}=await fixture(t,true);
 await page.getByRole('button',{name:'Nouvelle publication',exact:true}).click();const modal=page.getByRole('dialog');await modal.waitFor();await modal.getByText('fixture-a',{exact:true}).first().click();
 await modal.locator('textarea.sx-text').fill('Draft sans doublon');await modal.getByLabel('Fuseau horaire').selectOption('Europe/Paris');await modal.locator('input[type=datetime-local]').fill('2027-01-15T10:00');
 const ask=modal.getByRole('button',{name:/Demander la validation/});await ask.click();await modal.getByRole('alert').filter({hasText:'Validation temporairement indisponible'}).waitFor();assert.equal(posts.length,1);assert.equal(requests[0].body.scheduledAt,'2027-01-15T09:00:00.000Z');await ask.click();await modal.getByText('À valider',{exact:true}).first().waitFor();
 assert.deepEqual(requests.map(r=>r.path),['/api/social/posts','/api/social/posts/draft-1/request-approval','/api/social/posts/draft-1/request-approval']);assert.equal(posts.length,1);assert.deepEqual(errors,[]);
});
