import {test,expect} from '@playwright/test';
test('real WebGL scene, state controls, profile history and persistence',async({page},info)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await expect(page.locator('#viewport canvas')).toBeVisible();
 await expect(page.locator('#error')).toHaveText('');
 await expect(page.locator('#fps')).toHaveText(/^[1-9][0-9]* FPS$/,{timeout:15000});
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
 await page.screenshot({path:info.outputPath('desktop.png'),fullPage:true});
 expect(errors).toEqual([]);
});
test('mobile layout, camera and reduced motion',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');await expect(page.locator('#viewport canvas')).toBeVisible();
 await expect(page.locator('#reduced')).toBeChecked();
 await expect(page.locator('#error')).toHaveText('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#reset').click();await page.locator('#personality').selectOption('calm');await page.locator('#state').selectOption('sleeping');
 await page.screenshot({path:info.outputPath('mobile.png'),fullPage:true});
});
