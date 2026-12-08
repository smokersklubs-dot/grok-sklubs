import {test,expect} from '@playwright/test';

test('illustrated review shows all forms and colors, keeps an explicit choice and works on mobile',async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setViewportSize({width:1440,height:1100});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/?dev=plush&lang=fr',{waitUntil:'networkidle'});
  await expect(page.getByTestId('plush-picker')).toBeVisible();
  await expect(page.locator('[data-testid^="plush-shape-"]')).toHaveCount(18);
  await expect(page.locator('[data-testid^="plush-color-"]')).toHaveCount(12);
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByTestId('plush-color-turquoise').click();
  await page.getByTestId('plush-shape-15').click();
  await page.waitForLoadState('networkidle');
  const portrait=page.getByTestId('plush-portrait').first();
  await expect(portrait).toHaveAttribute('data-plush-shape','15');
  await expect(portrait).toHaveAttribute('data-plush-color','turquoise');
  await expect(portrait).toHaveAttribute('data-paused','true');
  // `meet` leaves letterboxing: adjacent atlas cells must not paint into those margins.
  const clips=await page.locator('.plush-portrait-art').evaluateAll(svgs=>svgs.map(svg=>{
    const box=svg.viewBox.baseVal,clip=svg.querySelector('clipPath'),rect=clip?.querySelector('rect');
    return {id:clip?.id,units:clip?.getAttribute('clipPathUnits'),imageClip:svg.querySelector('image')?.getAttribute('clip-path'),
      viewBox:[box.x,box.y,box.width,box.height],
      rect:rect?[rect.x.baseVal.value,rect.y.baseVal.value,rect.width.baseVal.value,rect.height.baseVal.value]:null};
  }));
  expect(clips.length).toBeGreaterThan(0);
  expect(new Set(clips.map(clip=>clip.id)).size).toBe(clips.length);
  for(const clip of clips){
    expect(clip.id).toBeTruthy();
    expect(clip.units).toBe('userSpaceOnUse');
    expect(clip.rect).toEqual(clip.viewBox);
    expect(clip.imageClip).toBe(`url(#${clip.id})`);
  }
  await page.screenshot({path:info.outputPath('plush-preview-desktop.png'),fullPage:true});
  const colorIds=await page.locator('[data-testid^="plush-color-"]').evaluateAll(buttons=>
    buttons.map(button=>button.dataset.testid.replace('plush-color-','')));
  const shapes=page.locator('.plush-picker-shapes');
  for(const id of colorIds){
    await page.getByTestId(`plush-color-${id}`).click();
    await expect(shapes.locator(`.plush-picker-thumbnail[data-plush-color="${id}"]`)).toHaveCount(18);
    await page.waitForLoadState('networkidle');
    await shapes.screenshot({path:info.outputPath(`plush-grid-${id}.png`)});
  }
  await page.getByTestId('plush-color-turquoise').click();
  await expect(portrait).toHaveAttribute('data-plush-color','turquoise');
  await page.getByTestId('plush-apply').click();
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByTestId('plush-shape-15')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByTestId('plush-color-turquoise')).toHaveAttribute('aria-pressed','true');
  await page.getByTestId('plush-demo-state-listening').click();
  await expect(page.getByTestId('plush-portrait').first()).toHaveAttribute('data-state','listening');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.getByTestId('plush-demo-state-happy').click();
  await expect(page.getByTestId('plush-portrait').first()).toHaveAttribute('data-paused','false');
  await expect.poll(()=>page.getByTestId('plush-portrait').first().evaluate(el=>getComputedStyle(el.querySelector('.plush-portrait-motion')).animationName)).toBe('plush-joy');
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByTestId('plush-color-cherry').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('plush-shape-18').click();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('plush-color-cherry')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const targets=await page.locator('[data-testid^="plush-color-"],[data-testid^="plush-shape-"]').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {width:r.width,height:r.height};}));
  expect(targets.every(r=>r.width>=44&&r.height>=44)).toBe(true);
  await page.screenshot({path:info.outputPath('plush-preview-mobile.png'),fullPage:true});
  expect(errors).toEqual([]);
});
