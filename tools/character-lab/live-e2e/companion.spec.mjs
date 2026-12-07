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


test('active motion follows real Web Audio samples and pointer without microphone',async({page},info)=>{
 await page.setViewportSize({width:1280,height:850});await page.emulateMedia({reducedMotion:'no-preference'});await open(page);await toggle(page);
 const panel=page.getByTestId('live-companion'),host=panel.locator('.companion-canvas');
 await expect(panel).toHaveAttribute('data-renderer-status','ready',{timeout:30000});
 const c=host.locator('canvas');await c.hover({position:{x:105,y:55}});
 await expect.poll(async()=>Number(await host.getAttribute('data-motion-gaze-x')),{timeout:15000}).toBeGreaterThan(.15);
 // A real oscillator -> analyser -> silent gain, measured by the same module as server voice.
 // The store event is simulated; no microphone, speech service, or live LLM is used.
 await page.evaluate(async()=>{
  const v=await import('/src/lib/voiceLevel.ts'),a=await import('/src/lib/audioLevel.ts');
  const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain(),analyser=ctx.createAnalyser(),mute=ctx.createGain();
  analyser.fftSize=1024;gain.gain.value=0;mute.gain.value=0;
  osc.connect(gain);gain.connect(analyser);analyser.connect(mute);mute.connect(ctx.destination);
  await ctx.resume();osc.start();
  window.__companionAudioTest={ctx,osc,gain,v};
  v.voiceAudioStarted(a.createAudioLevelSource(analyser));
  const s=window.__galleryStore.getState(),id=s.selectedId;
  window.__galleryStore.setState({call:{botId:id,status:'live',error:null,muted:false,speaking:true,listening:false,startedAt:Date.now(),lines:[],pipeline:'server',bargedAt:null}});
 });
 try{
  await canvasState(page,'speaking');await expect(host).toHaveAttribute('data-voice-signal','measured');
  await expect.poll(async()=>Number(await host.getAttribute('data-motion-audio')),{timeout:15000}).toBeLessThan(.05);
  await page.evaluate(()=>{window.__companionAudioTest.gain.gain.value=.45;});
  await expect.poll(async()=>Number(await host.getAttribute('data-motion-audio')),{timeout:15000}).toBeGreaterThan(.6);
  await expect.poll(async()=>Number(await host.getAttribute('data-motion-scale-y')),{timeout:15000}).toBeGreaterThan(1.07);
  await page.evaluate(()=>{window.__companionAudioTest.gain.gain.value=0;});
  await expect.poll(async()=>Number(await host.getAttribute('data-motion-audio')),{timeout:15000}).toBeLessThan(.05);
  await page.screenshot({path:info.outputPath('motion-audio-live.png'),timeout:20000});
 }finally{await page.evaluate(async()=>{const t=window.__companionAudioTest;if(t){t.v.voiceStopped();t.osc.stop();await t.ctx.close();delete window.__companionAudioTest;}});}
});


test('signature collection applies a saved NOVA profile in ChatView',async({page},info)=>{
 await page.setViewportSize({width:1280,height:850});await page.emulateMedia({reducedMotion:'reduce'});await open(page);await toggle(page);
 const panel=page.getByTestId('live-companion'),host=panel.locator('.companion-canvas');
 await expect(panel).toHaveAttribute('data-renderer-status','ready',{timeout:30000});
 await panel.locator('summary').click();await panel.getByLabel('Collection signature').selectOption('nova');await panel.getByRole('button',{name:'Appliquer le personnage'}).click();
 await expect(host).toHaveAttribute('data-profile-shape','nova');await expect(host).toHaveAttribute('data-profile-material','silicone');
 await panel.locator('summary').click();await panel.getByRole('button',{name:'Agrandir'}).click();await page.screenshot({path:info.outputPath('nova-in-chat.png'),timeout:20000});
 await panel.getByRole('button',{name:'Fermer'}).click();await toggle(page);
 await expect(host).toHaveAttribute('data-profile-shape','nova');
 await page.evaluate(()=>window.__galleryStore.getState().setTheme('dark'));
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await panel.getByRole('button',{name:'Agrandir'}).click();
 await page.screenshot({path:info.outputPath('nova-in-chat-dark.png'),timeout:20000});
 await page.setViewportSize({width:390,height:844});
 await expect(host.locator('canvas')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('nova-in-chat-mobile-dark.png'),timeout:20000});
 await panel.getByRole('button',{name:'Réduire'}).click();
 await page.screenshot({path:info.outputPath('nova-in-chat-mobile-compact.png'),timeout:20000});
});
