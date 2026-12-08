import {test,expect} from '@playwright/test';

test.use({video:{mode:'on',size:{width:1280,height:900}}});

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

test.describe('self-contained offline Boule preview', () => {
  test.use({viewport:{width:1280,height:900}});

  test('file preview works offline, changes its look and stops/resumes before mobile review', async ({page}, info) => {
    const errors = [], externalRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (!/^(file|data|blob):/.test(request.url())) externalRequests.push(request.url());
    });
    page.on('websocket', socket => externalRequests.push(socket.url()));
    // No HTTP server or dependency CDN can provide a missing asset to this file.
    await page.context().setOffline(true);
    await page.emulateMedia({reducedMotion:'no-preference'});
    const file = new URL('../preview-output/SKLUBOT_Boule_01.html', import.meta.url);
    await page.goto(file.href, {waitUntil:'load'});
    const root = page.locator('#sklubot-boule-preview');
    const stage = root.locator('.preview-stage');
    const diagnostic = () => root.evaluate(element => element.getPreviewDiagnostics?.());
    const ready = async () => {
      await expect(root).toHaveAttribute('data-status', 'ready', {timeout:30000});
      await expect(root.locator('[data-renderer] canvas')).toHaveCount(1);
      await expect.poll(async () => (await diagnostic())?.ready).toBe(true);
    };
    await ready();
    await page.screenshot({path:info.outputPath('offline-preview-desktop.png'),fullPage:true});
    for (const colour of ['charcoal','pearl','violet']) {
      const frames = (await diagnostic()).frames;
      await root.locator(`button[data-color="${colour}"]`).click();
      await stage.scrollIntoViewIfNeeded();
      await expect.poll(async () => (await diagnostic()).colorId).toBe(colour);
      await expect.poll(async () => (await diagnostic()).frames, {timeout:15000}).toBeGreaterThan(frames);
      if (colour !== 'violet') await stage.screenshot({path:info.outputPath(`offline-preview-${colour}.png`)});
    }
    for (const angle of ['side','front']) {
      await root.locator(`button[data-angle="${angle}"]`).click();
      await stage.scrollIntoViewIfNeeded();
      await expect.poll(async () => (await diagnostic()).angle).toBe(angle);
    }

    await root.locator('[data-state="speaking"]').click();
    const range = root.locator('[data-level]');
    await range.evaluate(element => {element.value = '.8'; element.dispatchEvent(new Event('input',{bubbles:true}));});
    await stage.scrollIntoViewIfNeeded();
    await expect.poll(async () => (await diagnostic()).voiceLevel, {timeout:15000}).toBeGreaterThan(.65);
    await root.locator('[data-pause]').click();
    await expect.poll(async () => (await diagnostic()).mode).toBe('paused');
    await expect.poll(async () => {
      const before = (await diagnostic()).frames;
      await page.waitForTimeout(180);
      return (await diagnostic()).frames === before;
    }, {timeout:10000}).toBe(true);
    const stoppedAt = (await diagnostic()).frames;
    await range.evaluate(element => {element.value = '.2'; element.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.waitForTimeout(350);
    expect((await diagnostic()).frames).toBe(stoppedAt);
    await expect(root.locator('[data-touch]')).toBeDisabled();
    await root.locator('[data-pause]').click();
    await expect.poll(async () => (await diagnostic()).frames, {timeout:15000}).toBeGreaterThan(stoppedAt);
    const touch = root.locator('[data-touch]');
    await expect(touch).toBeEnabled();
    await touch.focus();
    await page.keyboard.press('Space');
    await expect(touch).toBeFocused();
    await expect(root).toHaveAttribute('data-status', 'ready');

    // This verifies the comparison's lifecycle and framing, not a pixel-match quality claim.
    await root.locator('button[data-color="cherry"]').click();
    await root.locator('button[data-angle="side"]').click();
    await root.locator('[data-state="speaking"]').click();
    await range.evaluate(element => {element.value = '.7'; element.dispatchEvent(new Event('input',{bubbles:true}));});
    await stage.scrollIntoViewIfNeeded();
    await expect.poll(async () => (await diagnostic()).voiceLevel, {timeout:15000}).toBeGreaterThan(.6);
    const previousCanvas = await root.locator('[data-renderer] canvas').elementHandle();
    await root.locator('[data-compare]').click();
    await stage.scrollIntoViewIfNeeded();
    await ready();
    await expect(root).toHaveAttribute('data-comparing', 'true');
    expect(await previousCanvas.evaluate(canvas => canvas.isConnected)).toBe(false);
    await previousCanvas.dispose();
    expect(await diagnostic()).toMatchObject({colorId:'violet',angle:'front',state:'idle',mode:'paused',voiceLevel:0,canvasCount:1});
    await expect(root.locator('[data-reference-panel]')).toBeVisible();
    await expect(root.locator('[data-reference-note]')).toContainText('La référence est violette');
    await expect(root.locator('button[data-color="cherry"]')).toBeDisabled();
    await expect(root.locator('button[data-angle="side"]')).toBeDisabled();
    const reference = await root.locator('[data-reference-window]').evaluate(async svg => {
      const box = svg.viewBox.baseVal, image = svg.querySelector('image'), rect = svg.querySelector('clipPath rect');
      const href = image.getAttribute('href'), decoded = new Image();
      decoded.src = href; await decoded.decode();
      return {viewBox:[box.x,box.y,box.width,box.height],
        clip:[rect.x.baseVal.value,rect.y.baseVal.value,rect.width.baseVal.value,rect.height.baseVal.value],
        imageClip:image.getAttribute('clip-path'), embeddedPng:href.startsWith('data:image/png;base64,iVBORw0KGgo'),
        size:[decoded.naturalWidth,decoded.naturalHeight]};
    });
    expect(reference).toEqual({viewBox:[60,80,460,430],clip:[60,80,460,430],
      imageClip:'url(#boule-original-window)',embeddedPng:true,size:[1536,1024]});
    await page.screenshot({path:info.outputPath('fidelity-comparison-desktop.png'),fullPage:true});
    await root.locator('[data-pause]').click();
    await stage.scrollIntoViewIfNeeded();
    await expect(root).toHaveAttribute('data-comparing', 'false');
    await expect(root.locator('[data-reference-panel]')).toBeHidden();
    await expect(root.locator('button[data-color="cherry"]')).toBeEnabled();
    await expect.poll(async () => {
      const d = await diagnostic(); return {colorId:d.colorId,angle:d.angle,state:d.state,mode:d.mode};
    }).toEqual({colorId:'cherry',angle:'side',state:'speaking',mode:'animated'});
    await expect.poll(async () => (await diagnostic()).voiceLevel, {timeout:15000}).toBeGreaterThan(.6);

    await page.setViewportSize({width:390,height:844});
    await page.reload({waitUntil:'load'});
    await ready();
    expect((await diagnostic()).lod).toBe('compact');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('offline-preview-mobile-390.png'),fullPage:true});
    await root.locator('[data-compare]').click();
    // The added reference panel moves the toolbar; bring the canvas back into view before waiting for its first frame.
    await stage.scrollIntoViewIfNeeded();
    await ready();
    await expect(root).toHaveAttribute('data-comparing', 'true');
    await expect(root.locator('[data-reference-panel]')).toBeVisible();
    expect(await diagnostic()).toMatchObject({colorId:'violet',angle:'front',state:'idle',mode:'paused',voiceLevel:0,canvasCount:1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('fidelity-comparison-mobile.png'),fullPage:true});
    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
});
