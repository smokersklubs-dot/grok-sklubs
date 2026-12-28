import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mustRun} from './require-env.mjs';
let chromium;try{({chromium}=await import('playwright'))}catch{}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=','base64');
test('real Chromium: video MP4 and Design PNG buttons open a seeded Social editor, with one explicitly saved draft each and no publishing',{skip:mustRun('SKLUBOT_REQUIRE_BROWSER',!chromium&&'Playwright missing'),timeout:150000},async t=>{
 const {createServer}=await import('vite');const server=await createServer({root:new URL('../',import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:'error'});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await browser.newPage({locale:'fr-FR',viewport:{width:1440,height:1000}}); const errors=[],posts=[],writes=[],prepares=[];page.on('pageerror',e=>errors.push(e.message));
 const media=(id,name,kind,mime)=>({id,name,kind,mime,source:'library',bytes:120,url:'/api/social/media/'+id+'/preview'});
 const files=[media('video-real','preuve.mp4','video','video/mp4'),media('png-real','design.png','image','image/png')];
 const overview={remoteEnabled:false,agentToolsEnabled:false,stats:{scheduled:0,awaiting:0,accounts:0,needsReauth:0,publishedWeek:0,failed:0},networks:[],accounts:[],telegramBots:[],sandbox:false,redirectUri:''};
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname,method=r.request().method();
  if(path.includes('/studio-mp4')&&method==='GET')return r.fulfill({json:{job:{id:'rendered-job',state:'ready',file:{path:'exports/preuve.mp4',name:'preuve.mp4'},narration:false,language:'fr'}}});
  if(path==='/api/social/overview')return r.fulfill({json:overview});
  if(path==='/api/social/posts'&&method==='GET')return r.fulfill({json:{posts}});
  if(path==='/api/social/campaigns')return r.fulfill({json:{campaigns:[]}});
  if(path.includes('/social/signatures'))return r.fulfill({json:{signatures:[]}});
  if(path==='/api/social/media/png-real/preview')return r.fulfill({contentType:'image/png',body:png});
  if(path==='/api/social/media/video-real/preview')return r.fulfill({contentType:'video/mp4',body:Buffer.alloc(16)});
  if((path==='/api/social/media'||path==='/api/design/docs/design-one/social-media')&&method==='POST'){
    assert.equal(r.request().headers()['x-sklubot-account'],'owner');
    prepares.push({path,body:r.request().postDataJSON()});
    return r.fulfill({json:{media:path==='/api/social/media'?files[0]:files[1]}});
  }
  if(path==='/api/social/posts'&&method==='POST'){
    const body=r.request().postDataJSON();writes.push({path,body});
    const post={...body,id:'draft-'+(posts.length+1),revision:1,media:body.media.map(m=>({...files.find(f=>f.id===m.id),alt:m.alt})),deliveries:[],createdBy:'user',status:'draft',createdAt:Date.now(),updatedAt:Date.now()};posts.unshift(post);return r.fulfill({status:201,json:{post}});
  }
  if(method!=='GET'&&(path.startsWith('/api/social/')||path.startsWith('/api/design/')))writes.push({path,method});return r.fulfill({status:404,json:{error:'fixture'}});
 });
 const url=server.resolvedUrls.local[0]+'studio-social-handoff.html';
 const body=await server.transformIndexHtml('/studio-social-handoff.html',`<!doctype html><html lang="fr"><body><div id="root"></div><script type="module">
 import React from "react";import {createRoot} from "react-dom/client";import {SocialStudio} from "/src/components/SocialStudio.tsx";import {StudioMp4} from "/src/components/StudioMp4.tsx";import {DesignPanels} from "/src/components/design/DesignPanels.tsx";import {setLocale} from "/src/i18n/index.ts";import {useStore} from "/src/store.ts";
 import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/panels.css";
 await setLocale("fr");useStore.setState({user:{id:"owner"},view:"home",bots:{a:{id:"fixture-bot",kind:"agent",name:"Fixture"}},selectedId:null});
 const doc={v:1,width:320,height:240,pages:[{id:"p1",name:"Cover",background:"#ffffff",nodes:[]},{id:"p2",name:"Color",background:"#000000",nodes:[]}]};
 function Test(){const view=useStore(s=>s.view);return React.createElement(React.Fragment,null,
 React.createElement("button",{onClick:()=>useStore.getState().setView("home")},"Video fixture"),React.createElement("button",{onClick:()=>useStore.getState().setView("design")},"Design fixture"), view==="social"?React.createElement(SocialStudio):view==="design"?React.createElement(DesignPanels,{panel:"export",design:{id:"design-one",title:"Mon design",version:2,botId:"fixture-bot",doc},doc,pageId:"p2",dirty:false,studio:{exports:["png"]},tokens:{},onSave:async()=>{},onAdd:()=>{},onReplaced:()=>{},onBot:()=>{}}):React.createElement(StudioMp4,{bot:"fixture-bot",name:"artifact-video-fixture",version:1,canNarrate:false,dirty:false}));}
 createRoot(document.getElementById("root")).render(React.createElement(Test));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:'text/html',body}));await page.goto(url);
 const prepare=page.getByRole('button',{name:'Préparer une publication',exact:true});await prepare.waitFor();await prepare.click();
 const dialog=page.getByRole('dialog');await dialog.waitFor();
 assert.equal(posts.length,0);assert.deepEqual(prepares[0],{path:'/api/social/media',body:{botId:'fixture-bot',path:'exports/preuve.mp4',reuse:true}});
 await dialog.getByLabel('Texte alternatif de « preuve.mp4 »').waitFor();
 await dialog.locator('textarea.sx-text').fill('Post vidéo');
 await dialog.getByRole('button',{name:'Enregistrer le brouillon',exact:true}).click();
 await page.getByText('Brouillon enregistré.',{exact:false}).first().waitFor();assert.equal(posts.length,1);assert.deepEqual(writes[0].body.media,[{id:'video-real',alt:''}]);assert.deepEqual(writes[0].body.accounts,[]);
 await dialog.getByRole('button',{name:'Fermer',exact:true}).first().click();
 await page.getByRole('button',{name:'Design fixture'}).click();
 const designButton=page.getByRole('button',{name:'Préparer une publication · PNG',exact:true});await designButton.waitFor();await designButton.click();
 await dialog.waitFor();
 assert.equal(posts.length,1);assert.deepEqual(prepares[1],{path:'/api/design/docs/design-one/social-media',body:{expected:2,page:1,scale:1,botId:'fixture-bot'}});
 await dialog.getByLabel('Texte alternatif de « design.png »').waitFor();await dialog.locator('textarea.sx-text').fill('Post design');
 await dialog.getByRole('button',{name:'Enregistrer le brouillon',exact:true}).click();await page.getByText('Brouillon enregistré.',{exact:false}).first().waitFor();
 assert.equal(posts.length,2);assert.deepEqual(writes[1].body.media,[{id:'png-real',alt:''}]);assert.deepEqual(writes[1].body.accounts,[]);
 assert.equal(writes.length,2);assert.deepEqual(errors,[]);
});
