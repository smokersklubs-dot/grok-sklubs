import {test,expect} from '@playwright/test';
test('real WebGL scene, state controls, profile history and persistence',async({page},info)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await expect(page.locator('#viewport canvas')).toBeVisible();
 await expect(page.locator('#error')).toHaveText('');
 await expect(page.locator('#fps')).toHaveText(/^\d+\.\d FPS$/,{timeout:15000});
 expect(parseFloat(await page.locator('#fps').textContent())).toBeGreaterThan(0);
 expect(await page.locator('#viewport canvas').evaluate(c=>!!c.getContext('webgl2'))).toBe(true);
 await page.locator('#shape').selectOption('drop');await page.locator('#material').selectOption('jelly');
 await page.locator('#state').selectOption('thinking');await page.locator('#touch').click();
 await page.locator('#undo').click();await expect(page.locator('#material')).toHaveValue('silicone');
 await page.locator('#redo').click();await expect(page.locator('#material')).toHaveValue('jelly');
 await page.locator('#save-local').click();await page.reload();
 await page.locator('#load-local').click();await expect(page.locator('#shape')).toHaveValue('drop');
 await expect(page.locator('#material')).toHaveValue('jelly');
 await page.locator('#import-profile').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"schemaVersion":99}')});
 await expect(page.locator('#profile-status')).toContainText('Import refusé');
 const download=page.waitForEvent('download');await page.locator('#save').click();expect((await download).suggestedFilename()).toBe('sklubot-character-profile.json');
 await page.locator('#viewport').scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('desktop.png'),timeout:20000});
 expect(errors).toEqual([]);
});
test('mobile layout, camera and reduced motion',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');await expect(page.locator('#viewport canvas')).toBeVisible();
 await expect(page.locator('#reduced')).toBeChecked();
 await expect(page.locator('#error')).toHaveText('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#reset').click();await page.locator('#personality').selectOption('calm');await page.locator('#state').selectOption('sleeping');
 await expect(page.locator('#personality')).toHaveValue('calm');await expect(page.locator('#state')).toHaveValue('sleeping');
 await page.locator('#viewport').scrollIntoViewIfNeeded();
 await expect(page.locator('#fps')).toHaveText('Rendu à la demande');
 await page.screenshot({path:info.outputPath('mobile.png'),timeout:20000});
});

test('factory updates actual scene and restores migrated profile',async({page},info)=>{const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');const view=page.locator('#viewport');await expect(view.locator('canvas')).toBeVisible();await page.locator('#shape').selectOption('ghost');await page.locator('#material').selectOption('pearl');await page.locator('#eyeStyle').selectOption('round');await page.locator('#accessory').selectOption('halo');await view.scrollIntoViewIfNeeded();await expect(view).toHaveAttribute('data-rendered-shape','ghost');await expect(view).toHaveAttribute('data-rendered-material','pearl');await expect(view).toHaveAttribute('data-rendered-eyes','round');await expect(view).toHaveAttribute('data-rendered-accessory','halo');await page.screenshot({path:info.outputPath('factory-ghost.png'),timeout:20000});await page.locator('#save-local').click();await page.reload();await page.locator('#load-local').click();await expect(page.locator('#accessory')).toHaveValue('halo');const v1={schemaVersion:1,shape:'drop',material:'jelly',color:'#abcdef',personality:'calm',energy:.5,stiffness:90,damping:13,reducedMotion:true};await page.locator('#import-profile').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v1))});await expect(page.locator('#profile-status')).toContainText('Profil importé');await expect(page.locator('#shape')).toHaveValue('drop');await expect(page.locator('#accessory')).toHaveValue('none');await expect(page.locator('#error')).toHaveText('');expect(errors).toEqual([]);});


test('signature collection renders all twelve sculpts in the real lab',async({page},info)=>{
 test.setTimeout(180000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:1280,height:850});await page.goto('/');
 const viewport=page.locator('#viewport');await expect(viewport.locator('canvas')).toBeVisible();
 const presets=[['nova','nova'],['aqua','drop'],['flux','flame'],['mochi','pebble'],['onyx','orbit'],['sol','star'],['moss','seed'],['echo','cloud'],['pixel','cube'],['love','heart'],['mercury','ripple'],['ghost','ghost']];
 await expect(page.locator('#collection option')).toHaveCount(13);
 for(const [id,shape] of presets){
  await page.locator('#collection').selectOption(id);await page.locator('#apply-collection').click();
  await expect(viewport).toHaveAttribute('data-rendered-shape',shape);await expect(page.locator('#error')).toHaveText('');
  if(['nova','flux','mochi','ghost'].includes(id))await viewport.screenshot({path:info.outputPath(id+'.png'),timeout:20000});
 }
 await page.locator('#undo').click();await expect(viewport).toHaveAttribute('data-rendered-shape','ripple');expect(errors).toEqual([]);
});
