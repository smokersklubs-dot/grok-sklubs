import {test, expect} from '@playwright/test';

// Real ChatView, components and store; gallery identities/events and audio are test data.
// These scenarios do not prove an authenticated model task, a real voice call or a 3D plush model.
const galleryPath = '/?dev=gallery&embed=1&section=chat&test=1&lang=fr';
const selectionPrefix = 'sklubot.plush.selection.v1:';

async function openChat(page, {mobile = false, reduced = true} = {}) {
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1280,height:900});
  await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
  await page.goto(galleryPath, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => !!window.__galleryStore && !!document.querySelector('.bot-pill'), null, {timeout:45000});
  await showCompanion(page);
  return page.getByTestId('live-companion');
}

async function showCompanion(page) {
  await page.locator('.bot-pill').click();
  await page.getByRole('menuitem', {name:'Afficher le compagnon', exact:true}).click();
  await expect(page.getByTestId('live-companion')).toBeVisible();
}

async function openPicker(page) {
  await page.getByTestId('plush-open').click();
  const dialog = page.getByRole('dialog', {name:'Collection peluche', exact:true});
  await expect(dialog.getByTestId('plush-picker')).toBeVisible();
  return dialog;
}

async function applyChoice(page, shapeId = '15', colorId = 'midnight') {
  const dialog = await openPicker(page);
  await dialog.getByTestId(`plush-shape-${shapeId}`).click();
  await dialog.getByTestId(`plush-color-${colorId}`).click();
  await dialog.getByTestId('plush-apply').click();
  await expect(dialog).toHaveCount(0);
  const panel = page.getByTestId('live-companion');
  await expect(panel).toHaveAttribute('data-renderer-mode', 'illustrated');
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-shape', shapeId);
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-color', colorId);
}

async function storedSelections(page) {
  return page.evaluate(prefix => Object.fromEntries(Object.keys(localStorage)
    .filter(key => key.startsWith(prefix)).map(key => [key, localStorage.getItem(key)])), selectionPrefix);
}

async function activity(page, kind, awaiting = false) {
  await page.evaluate(({kind, awaiting}) => {
    const store = window.__galleryStore, s = store.getState(), id = s.selectedId;
    store.setState({live:{...s.live, [id]:{...s.live[id], running:!!kind,
      activity:kind ? {kind, since:Date.now()} : null,
      awaiting:awaiting ? {reason:'approval', since:Date.now()} : null}}});
  }, {kind, awaiting});
}

async function call(page, otherBot = false) {
  await page.evaluate(async other => {
    const store = window.__galleryStore, s = store.getState();
    const voice = await import('/src/lib/voiceLevel.ts');
    voice.voiceStopped();
    voice.voiceAudioStarted(() => .65);
    store.setState({call:{botId:other ? 'another-bot' : s.selectedId, status:'live', error:null,
      muted:false, speaking:true, listening:false, startedAt:Date.now(), lines:[], pipeline:'server', bargedAt:null}});
  }, otherBot);
}

test('illustrated choice needs Apply, persists after reopening, and preserves the saved 3D profile', async ({page}, info) => {
  const panel = await openChat(page);
  await expect(panel).toHaveAttribute('data-renderer-status', 'ready', {timeout:30000});
  await panel.locator('summary').click();
  await panel.getByLabel('Collection signature').selectOption('nova');
  await panel.getByRole('button', {name:'Appliquer le personnage', exact:true}).click();
  await expect(panel.locator('.companion-canvas')).toHaveAttribute('data-profile-shape', 'nova');
  await panel.locator('summary').click();
  expect(await storedSelections(page)).toEqual({});

  let dialog = await openPicker(page);
  await dialog.getByTestId('plush-shape-15').click();
  await dialog.getByTestId('plush-color-midnight').click();
  await expect(dialog.locator('.plush-picker-portrait')).toHaveAttribute('data-plush-shape', '15');
  await expect(dialog.locator('.plush-picker-portrait')).toHaveAttribute('data-plush-color', 'midnight');
  await expect(panel).toHaveAttribute('data-renderer-mode', '3d');
  expect(await storedSelections(page)).toEqual({});
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(panel).toHaveAttribute('data-renderer-mode', '3d');
  expect(await storedSelections(page)).toEqual({});

  await applyChoice(page);
  await expect(panel.locator('canvas')).toHaveCount(0);
  const saved = await storedSelections(page);
  expect(Object.keys(saved)).toHaveLength(1);
  expect(JSON.parse(Object.values(saved)[0])).toEqual({schemaVersion:1, shapeId:'15', colorId:'midnight'});
  await panel.getByRole('button', {name:'Fermer', exact:true}).click();
  await showCompanion(page);
  await expect(panel).toHaveAttribute('data-renderer-mode', 'illustrated');
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-shape', '15');
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-color', 'midnight');
  await expect(panel.locator('canvas')).toHaveCount(0);
  expect(await storedSelections(page)).toEqual(saved);
  await page.screenshot({path:info.outputPath('plush-desktop-saved.png'), timeout:20000});

  await page.getByTestId('plush-back-3d').click();
  await expect(panel).toHaveAttribute('data-renderer-mode', '3d');
  await expect(panel).toHaveAttribute('data-renderer-status', 'ready', {timeout:30000});
  await expect(panel).toHaveAttribute('data-custom-profile', 'yes');
  await expect(panel.locator('.companion-canvas')).toHaveAttribute('data-profile-shape', 'nova');
  await expect(panel.locator('canvas')).toBeVisible();
  expect(await storedSelections(page)).toEqual({});
});

test('saved choices are isolated by account and other-bot data survives a reset', async ({page}, info) => {
  const panel = await openChat(page);
  const identity = await page.evaluate(prefix => {
    const s = window.__galleryStore.getState(), otherKey = prefix + JSON.stringify([s.user.id, 'another-bot']);
    localStorage.setItem(otherKey, JSON.stringify({schemaVersion:1, shapeId:'07', colorId:'rose'}));
    return {accountId:s.user.id, botId:s.selectedId, otherKey};
  }, selectionPrefix);
  await panel.getByRole('button', {name:'Fermer', exact:true}).click();
  await showCompanion(page);
  await expect(panel).toHaveAttribute('data-renderer-mode', '3d');
  await applyChoice(page, '15', 'midnight');

  await page.evaluate(() => {
    const s = window.__galleryStore.getState();
    window.__galleryStore.setState({user:{...s.user, id:'gallery-second-account'}});
  });
  await expect(panel).toHaveAttribute('data-renderer-mode', '3d');
  await expect(panel.getByTestId('plush-portrait')).toHaveCount(0);
  await applyChoice(page, '13', 'pearl');
  await page.evaluate(accountId => {
    const s = window.__galleryStore.getState();
    window.__galleryStore.setState({user:{...s.user, id:accountId}});
  }, identity.accountId);
  await expect(panel).toHaveAttribute('data-renderer-mode', 'illustrated');
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-shape', '15');
  await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-color', 'midnight');
  await page.screenshot({path:info.outputPath('plush-account-restored.png'), timeout:20000});

  const before = await storedSelections(page);
  expect(Object.keys(before)).toHaveLength(3);
  await panel.getByTestId('plush-back-3d').click();
  const after = await storedSelections(page);
  expect(Object.keys(after)).toHaveLength(2);
  expect(after[identity.otherKey]).toBe(before[identity.otherKey]);
  const secondKey = selectionPrefix + JSON.stringify(['gallery-second-account', identity.botId]);
  expect(after[secondKey]).toBe(before[secondKey]);
});

test('illustrated portrait follows store activity, approval priority and only its own measured call', async ({page}, info) => {
  const panel = await openChat(page, {reduced:false});
  await applyChoice(page, '09', 'turquoise');
  const portrait = panel.getByTestId('plush-portrait');
  await activity(page, 'searching');
  await expect(portrait).toHaveAttribute('data-state', 'searching');
  await activity(page, 'searching', true);
  await expect(portrait).toHaveAttribute('data-state', 'waiting');
  await call(page);
  await expect(portrait).toHaveAttribute('data-state', 'waiting');
  await expect(portrait).toHaveAttribute('data-voice-level', '0.000');
  await expect(panel).not.toContainText('Audio mesuré');

  await activity(page, null);
  await expect(portrait).toHaveAttribute('data-state', 'speaking');
  await expect(panel).toContainText('Audio mesuré');
  await expect.poll(async () => Number(await portrait.getAttribute('data-voice-level')), {timeout:15000}).toBeGreaterThan(.6);
  await expect.poll(async () => Number(await portrait.getAttribute('data-voice-level'))).toBeLessThan(.7);
  await expect(panel.locator('canvas')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('plush-measured-audio.png'), timeout:20000});

  // A temporarily unavailable reader must clear the signal without stopping future samples.
  await page.evaluate(async () => {
    const voice = await import('/src/lib/voiceLevel.ts');
    voice.voiceAudioStarted(() => {throw new Error('test unavailable sample');});
  });
  await expect(portrait).toHaveAttribute('data-voice-level', '0.000');
  await expect(panel).not.toContainText('Audio mesuré');
  await page.evaluate(async () => {
    const voice = await import('/src/lib/voiceLevel.ts');
    voice.voiceAudioStarted(() => .65);
  });
  await expect(panel).toContainText('Audio mesuré');
  await expect.poll(async () => Number(await portrait.getAttribute('data-voice-level')), {timeout:15000}).toBeGreaterThan(.6);

  // Track every exposed level during resume, so even a brief stale .65 cannot pass as silence.
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(portrait).toHaveAttribute('data-paused', 'true');
  await expect(portrait).toHaveAttribute('data-voice-level', '0.000');
  await portrait.evaluate(async el => {
    const voice = await import('/src/lib/voiceLevel.ts');
    const watch = {peak:0, samples:0, observer:null};
    watch.observer = new MutationObserver(records => {
      for (const record of records) watch.peak = Math.max(watch.peak,
        Number(record.oldValue) || 0, Number(el.getAttribute('data-voice-level')) || 0);
    });
    watch.observer.observe(el, {attributes:true, attributeFilter:['data-voice-level'], attributeOldValue:true});
    window.__plushAudioRegression = watch;
    voice.voiceAudioStarted(() => {watch.samples++; return 0;});
  });
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(portrait).toHaveAttribute('data-paused', 'false');
  await expect(portrait).toHaveAttribute('data-voice-level', '0.000');
  await page.evaluate(() => {window.__plushAudioRegression.samples = 0;});
  await expect.poll(() => page.evaluate(() => window.__plushAudioRegression.samples)).toBeGreaterThanOrEqual(3);
  const resumedPeak = await page.evaluate(() => {
    const watch = window.__plushAudioRegression;
    watch.observer.disconnect();
    delete window.__plushAudioRegression;
    return watch.peak;
  });
  expect(resumedPeak).toBe(0);

  await call(page, true);
  await expect(portrait).toHaveAttribute('data-state', 'idle');
  await expect(portrait).toHaveAttribute('data-voice-level', '0.000');
  await expect(panel).not.toContainText('Audio mesuré');
  await page.evaluate(async () => {
    const voice = await import('/src/lib/voiceLevel.ts');
    voice.voiceStopped();
    window.__galleryStore.setState({call:null});
  });
});

test('mobile picker works by keyboard, fits its dialog and honors reduced motion', async ({page}, info) => {
  const panel = await openChat(page, {mobile:true, reduced:true});
  const dialog = await openPicker(page);
  await expect(dialog.locator('[data-testid^="plush-shape-"]')).toHaveCount(18);
  await expect(dialog.locator('[data-testid^="plush-color-"]')).toHaveCount(12);
  const shape = dialog.getByTestId('plush-shape-17');
  await shape.focus();
  await page.keyboard.press('Space');
  await expect(shape).toHaveAttribute('aria-pressed', 'true');
  const color = dialog.getByTestId('plush-color-pearl');
  await color.focus();
  await page.keyboard.press('Enter');
  await expect(color).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.plush-picker-portrait')).toHaveAttribute('data-paused', 'true');
  await expect(dialog.locator('.plush-picker-thumbnail[data-paused="true"]')).toHaveCount(18);

  const fit = await dialog.evaluate(el => {
    const box = el.getBoundingClientRect();
    return {x:box.x, right:box.right, width:box.width, contentFits:el.scrollWidth <= el.clientWidth + 1,
      viewportWidth:innerWidth, documentFits:document.documentElement.scrollWidth <= innerWidth};
  });
  expect(fit.x).toBeGreaterThanOrEqual(0);
  expect(fit.right).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.contentFits).toBe(true);
  expect(fit.documentFits).toBe(true);
  const targets = await dialog.locator('[data-testid^="plush-shape-"], [data-testid^="plush-color-"], [data-testid="plush-apply"]').evaluateAll(buttons =>
    buttons.map(button => {const r = button.getBoundingClientRect(); return {id:button.dataset.testid, width:r.width, height:r.height};}));
  expect(targets.filter(target => target.width < 43.9 || target.height < 43.9)).toEqual([]);
  await dialog.getByTestId('plush-shape-18').focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', {name:'Fermer', exact:true})).toBeFocused();
  await dialog.getByRole('heading', {name:'Collection peluche', exact:true}).first().scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath('plush-mobile-picker.png'), timeout:20000});

  await dialog.getByTestId('plush-apply').click();
  await expect(dialog).toHaveCount(0);
  const portrait = panel.getByTestId('plush-portrait');
  await expect(portrait).toHaveAttribute('data-plush-shape', '17');
  await expect(portrait).toHaveAttribute('data-plush-color', 'pearl');
  await expect(portrait).toHaveAttribute('data-paused', 'true');
  expect(await portrait.locator('.plush-portrait-motion').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('plush-mobile-applied.png'), timeout:20000});
});
