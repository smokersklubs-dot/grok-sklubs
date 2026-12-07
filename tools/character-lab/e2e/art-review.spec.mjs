import {test,expect} from '@playwright/test';

test('NOVA art review preserves the profile across views and honours system reduced motion',async({page},info)=>{
 test.setTimeout(180000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.setViewportSize({width:1280,height:850});
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');
 const viewport=page.locator('#viewport');
 await page.locator('#collection').selectOption('nova');await page.locator('#apply-collection').click();
 await expect(viewport).toHaveAttribute('data-rendered-shape','nova');
 await expect(page.locator('#turntable')).toBeDisabled();
 for(const theme of ['dark','light']){
  await page.locator('#stage-theme').selectOption(theme);
  for(const angle of ['front','quarter','profile','back']){
   await page.locator('#view-angle').selectOption(angle);
   await expect(viewport).toHaveAttribute('data-review-angle',angle);
   await expect(viewport).toHaveAttribute('data-review-theme',theme);
   await expect(page.locator('#error')).toHaveText('');
   await viewport.screenshot({path:info.outputPath(`nova-${theme}-${angle}.png`),timeout:20000});
  }
 }
 await expect(page.locator('#color')).toHaveValue('#e8dfd3');
 await expect(page.locator('#shape')).toHaveValue('nova');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await expect(page.locator('#turntable')).toBeEnabled();await page.locator('#turntable').click();
 await expect(page.locator('#turntable')).toHaveAttribute('aria-pressed','true');
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(page.locator('#turntable')).toHaveAttribute('aria-pressed','false');
 await expect(page.locator('#turntable')).toBeDisabled();
 await expect(page.locator('#fps')).toHaveText('Rendu à la demande');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.locator('#reduced').check();
 await page.emulateMedia({reducedMotion:'reduce'});await page.emulateMedia({reducedMotion:'no-preference'});
 await expect(page.locator('#reduced')).toBeChecked();await expect(page.locator('#turntable')).toBeDisabled();
 await page.locator('#view-angle').selectOption('front');
 const desktopDistance=Number(await viewport.getAttribute('data-review-distance'));
 await page.setViewportSize({width:390,height:844});
 await viewport.scrollIntoViewIfNeeded();
 await expect.poll(async()=>Number(await viewport.getAttribute('data-review-distance'))).toBeGreaterThan(desktopDistance);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await viewport.screenshot({path:info.outputPath('nova-mobile-reframed.png'),timeout:20000});
 expect(errors).toEqual([]);
});
