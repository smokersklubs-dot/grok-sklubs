import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mustRun} from './require-env.mjs';
let chromium;try{({chromium}=await import('playwright'))}catch{}
// Small original silent color fixtures (32×24, MP4 H.264 / PNG), generated once with FFmpeg.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAI0lEQVR4nGNgYPhHYzRqwagFoxaMWjBqwagFoxaMWjAkLAAAkfL6Hxc65wEAAAAASUVORK5CYII=','base64');
const mp4=Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMybW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAl10cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAYAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHVbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABgG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUBzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAGABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAK/+EAF2dCwAraJflwEQAAAwABAAADAAgPEiagAQAEaM4PyAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABRwAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAEAAAQAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAEAAAAAQAAACRzdHN6AAAAAAAAAAAAAAAEAAACcAAAAAoAAAAKAAAACgAAABRzdGNvAAAAAAAAAAEAAANiAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2MS43LjEwMwAAAAhmcmVlAAAClm1kYXQAAAJTBgX//0/cRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MSBkZWJsb2NrPTA6MDowIGFuYWx5c2U9MDowIG1lPWRpYSBzdWJtZT0wIHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTAgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0wIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PTAgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTQgc2NlbmVjdXQ9MCBpbnRyYV9yZWZyZXNoPTAgcmM9Y3JmIG1idHJlZT0wIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTAAgAAAABVliIQ6EYoAAhKRwABCzjgACC5J114AAAAGQZogEKLAAAAABkGaQBCiwAAAAAZBmmAQosA=','base64');
test('real Chromium: video MP4 and Design PNG buttons open a seeded Social editor, with one explicitly saved draft each and no publishing',{skip:mustRun('SKLUBOT_REQUIRE_BROWSER',!chromium&&'Playwright missing'),timeout:150000},async t=>{
 const {createServer}=await import('vite');const server=await createServer({root:new URL('../',import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:'error'});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await browser.newPage({locale:'fr-FR',viewport:{width:1440,height:1000}}); const errors=[],posts=[],writes=[],prepares=[];page.on('pageerror',e=>errors.push(e.message));
 const media=(id,name,kind,mime)=>({id,name,kind,mime,source:'library',bytes:kind==='video'?mp4.length:png.length,url:'/api/social/media/'+id+'/preview'});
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
  if(path==='/api/social/media/video-real/preview')return r.fulfill({contentType:'video/mp4',body:mp4});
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
 import React from "react";import {createRoot} from "react-dom/client";import {SocialStudio} from "/src/components/SocialStudio.tsx";import {StudioMp4} from "/src/components/StudioMp4.tsx";import {DesignPanels} from "/src/components/design/DesignPanels.tsx";import {setLocale} from "/src/i18n/index.ts";import {useStore} from "/src/store.ts";import {designSearch} from "/src/lib/designRoute.ts";
 import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/panels.css";
 await setLocale("fr");useStore.setState({user:{id:"owner"},view:"home",bots:{a:{id:"fixture-bot",kind:"agent",name:"Fixture"}},selectedId:null});
 const doc={v:1,width:320,height:240,pages:[{id:"p1",name:"Cover",background:"#ffffff",nodes:[]},{id:"p2",name:"Color",background:"#000000",nodes:[]}]};
 function Test(){const view=useStore(s=>s.view);return React.createElement(React.Fragment,null,
 React.createElement("button",{onClick:()=>useStore.getState().setView("home")},"Video fixture"),React.createElement("button",{onClick:()=>{const u=new URL(location.href);u.search=designSearch("design-one");history.replaceState(history.state,"",u);useStore.getState().setView("design");}},"Design fixture"), view==="social"?React.createElement(SocialStudio):view==="design"?React.createElement(DesignPanels,{panel:"export",design:{id:"design-one",title:"Mon design",version:2,botId:"fixture-bot",doc},doc,pageId:"p2",dirty:false,studio:{exports:["png"]},tokens:{},onSave:async()=>{},onAdd:()=>{},onReplaced:()=>{},onBot:()=>{}}):React.createElement(StudioMp4,{bot:"fixture-bot",name:"artifact-video-fixture",version:1,canNarrate:false,dirty:false}));}
 createRoot(document.getElementById("root")).render(React.createElement(Test));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:'text/html',body}));await page.goto(url);
 const prepare=page.getByRole('button',{name:'Préparer une publication',exact:true});await prepare.waitFor();await prepare.click();
 const dialog=page.getByRole('dialog');await dialog.waitFor();
 assert.equal(posts.length,0);assert.deepEqual(prepares[0],{path:'/api/social/media',body:{botId:'fixture-bot',path:'exports/preuve.mp4',reuse:true}});
 await dialog.getByLabel('Texte alternatif de « preuve.mp4 »').waitFor();
 // The composer displays the video as a labelled media item, not an inline player. Verify the actual MP4 bytes
 // and content type fetched from the preview route. Chromium builds without the proprietary H.264 decoder
 // cannot establish playback parity; the fixture was independently decoded with FFmpeg (four frames, 1 second).
 const videoPreview=await page.evaluate(async()=>{const r=await fetch('/api/social/media/video-real/preview');const bytes=new Uint8Array(await r.arrayBuffer());return {status:r.status,mime:r.headers.get('content-type'),bytes:[...bytes],supportsH264:document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E00A"')};});
 assert.equal(videoPreview.status,200);assert.equal(videoPreview.mime,'video/mp4');assert.deepEqual(Buffer.from(videoPreview.bytes),mp4);t.diagnostic(`Chromium H.264: ${videoPreview.supportsH264||'not supported by this browser build'} (media handoff only)`);
 await dialog.locator('textarea.sx-text').fill('Post vidéo');
 await dialog.getByRole('button',{name:'Enregistrer le brouillon',exact:true}).click();
 await page.getByText('Brouillon enregistré.',{exact:false}).first().waitFor();assert.equal(posts.length,1);assert.deepEqual(writes[0].body.media,[{id:'video-real',alt:''}]);assert.deepEqual(writes[0].body.accounts,[]);
 await dialog.getByRole('button',{name:'Fermer',exact:true}).first().click();
 await page.getByRole('button',{name:'Design fixture'}).click();
 const designButton=page.getByRole('button',{name:'Préparer une publication · PNG',exact:true});await designButton.waitFor();
 // A stale address must be refused before the media request. Restore the actual native route and retry.
 await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('design','other-project');history.replaceState(history.state,'',u);});
 await designButton.click();await page.getByText('Impossible d’ouvrir ce média exporté.',{exact:false}).waitFor();assert.equal(prepares.length,1);assert.equal(posts.length,1);assert.equal(writes.length,1);
 await page.getByRole('button',{name:'Design fixture'}).click();await designButton.click();
 await dialog.waitFor();
 assert.equal(posts.length,1);assert.deepEqual(prepares[1],{path:'/api/design/docs/design-one/social-media',body:{expected:2,page:1,scale:1,botId:'fixture-bot'}});
 await dialog.getByLabel('Texte alternatif de « design.png »').waitFor();
 const imageMeta=await page.evaluate(async()=>{const i=new Image();i.src='/api/social/media/png-real/preview';await i.decode();return {width:i.naturalWidth,height:i.naturalHeight};});assert.deepEqual(imageMeta,{width:32,height:24});
 await dialog.locator('textarea.sx-text').fill('Post design');
 await dialog.getByRole('button',{name:'Enregistrer le brouillon',exact:true}).click();await page.getByText('Brouillon enregistré.',{exact:false}).first().waitFor();
 assert.equal(posts.length,2);assert.deepEqual(writes[1].body.media,[{id:'png-real',alt:''}]);assert.deepEqual(writes[1].body.accounts,[]);
 assert.equal(writes.length,2);assert.deepEqual(errors,[]);
});
