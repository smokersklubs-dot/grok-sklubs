import {test,expect} from '@playwright/test';
// Development gallery uses the real ChatView and store with fake server events, never real model tasks.
const path='/?dev=gallery&embed=1&section=chat&test=1&lang=fr';
async function open(page){
 await page.goto(path,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__galleryStore&&!!document.querySelector('.bot-pill'),null,{timeout:45000});
}
async function toggle(page){await page.locator('.bot-pill').click();await page.getByRole('menuitem',{name:'Afficher le compagnon 3D'}).click();}
const canvasState=(page,state)=>expect(page.locator('.companion-canvas')).toHaveAttribute('data-companion-state',state,{timeout:20000});
async function activity(page,kind){await page.evaluate(kind=>{
 const s=window.__galleryStore.getState(),id=s.selectedId;
 window.__galleryStore.setState({live:{...s.live,[id]:{...s.live[id],running:true,activity:{kind,since:Date.now()},awaiting:null}}});
 },kind);}
test('actual chat opens the companion only on demand; real store drives the scene and closing removes canvas',async({page},info)=>{
 await page.setViewportSize({width:1280,height:850});await page.emulateMedia({reducedMotion:'reduce'});await open(page);
 const panel=page.getByTestId('live-companion');await expect(panel).toHaveCount(0);
 await toggle(page);await expect(panel).toHaveAttribute('data-renderer-status','ready',{timeout:30000});
 await expect(panel.locator('canvas')).toBeVisible();await canvasState(page,'idle');
 await activity(page,'searching');await canvasState(page,'searching');
 await activity(page,'shell');await canvasState(page,'shell');
 await page.evaluate(()=>{const s=window.__galleryStore.getState(),id=s.selectedId;window.__galleryStore.setState({live:{...s.live,[id]:{...s.live[id],awaiting:{reason:'approval',since:Date.now()}}}});});
 await canvasState(page,'waiting');
 await page.screenshot({path:info.outputPath('live-chat-desktop.png'),timeout:20000});
 await panel.getByRole('button',{name:'Fermer'}).click();await expect(panel).toHaveCount(0);
 await expect(page.locator('.companion-canvas canvas')).toHaveCount(0);
});
test('mobile real chat, measured/estimated voice, other bot isolation and WebGL loss fallback',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await open(page);await toggle(page);
 const panel=page.getByTestId('live-companion');await expect(panel).toHaveAttribute('data-renderer-status','ready',{timeout:30000});
 const call=async(kind)=>page.evaluate(async kind=>{
  const s=window.__galleryStore.getState(),id=s.selectedId;
  // Import the same voice module from Vite and simulate a deterministic test source, not a model.
  const v=await import('/src/lib/voiceLevel.ts');
  v.voiceStopped();if(kind==='measured')v.voiceAudioStarted(()=>.65);if(kind==='estimated')v.voiceStarted();
  window.__galleryStore.setState({call:{botId:kind==='other'?'another-bot':id,status:'live',error:null,muted:false,speaking:true,listening:false,startedAt:Date.now(),lines:[],pipeline:kind==='estimated'?'browser':'server',bargedAt:null}});
 },kind);
 await call('measured');await canvasState(page,'speaking');await expect(page.locator('.companion-canvas')).toHaveAttribute('data-voice-signal','measured');await expect(panel).toContainText('Audio mesuré');
 await call('estimated');await expect(panel).toContainText('Rythme vocal estimé');
 await call('other');await canvasState(page,'idle');await expect(panel).not.toContainText('Audio mesuré');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('live-chat-mobile.png'),timeout:20000});
 await panel.locator('canvas').evaluate(c=>c.dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
 await expect(panel).toHaveAttribute('data-renderer-status','fallback');await expect(panel).toContainText('avatar d’origine');
 await expect(panel.locator('canvas')).toHaveCount(0);await expect(page.locator('.bot-pill')).toBeVisible();
});

test('Factory JSON profile is rendered in real chat, persists on reopen, and resets safely',async({page},info)=>{
 await page.setViewportSize({width:1280,height:850});await page.emulateMedia({reducedMotion:'reduce'});await open(page);await toggle(page);
 const panel=page.getByTestId('live-companion');await expect(panel).toHaveAttribute('data-renderer-status','ready',{timeout:30000});
 const canvas=panel.locator('.companion-canvas');
 const profile={schemaVersion:2,shape:'ghost',material:'pearl',color:'#c7b9fa',personality:'calm',energy:.5,stiffness:90,damping:13,reducedMotion:true,lobes:7,softness:.5,width:1.05,height:1,depth:1,eyeStyle:'round',eyeSize:1.1,eyeSpacing:1,eyeColor:'#090a0d',accessory:'halo'};
 await panel.locator('summary').click();await panel.locator('input[type=file]').setInputFiles({name:'ghost.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(profile))});
 await expect(panel).toHaveAttribute('data-custom-profile','yes');await expect(canvas).toHaveAttribute('data-profile-shape','ghost');await expect(canvas).toHaveAttribute('data-profile-material','pearl');await expect(canvas).toHaveAttribute('data-profile-accessory','halo');
 await panel.locator('input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"schemaVersion":9}')});
 await expect(panel).toContainText('Le profil existant est conservé');await expect(canvas).toHaveAttribute('data-profile-shape','ghost');
 await panel.locator('summary').click();await panel.getByRole('button',{name:'Agrandir'}).click();await expect(panel.getByRole('button',{name:'Réduire'})).toHaveAttribute('aria-expanded','true');
 await page.screenshot({path:info.outputPath('custom-live-companion.png'),timeout:20000});
 await panel.getByRole('button',{name:'Fermer'}).click();await toggle(page);await expect(panel).toHaveAttribute('data-custom-profile','yes');await expect(canvas).toHaveAttribute('data-profile-shape','ghost');
 await panel.locator('summary').click();await panel.getByRole('button',{name:'Rétablir l’apparence d’origine'}).click();await expect(panel).toHaveAttribute('data-custom-profile','no');await expect(canvas).toHaveAttribute('data-profile-shape','pebble');
});
