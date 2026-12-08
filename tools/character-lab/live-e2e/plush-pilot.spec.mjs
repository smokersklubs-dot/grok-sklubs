import {test, expect} from '@playwright/test';

// Real WebGL and ChatView; gallery events and the silent oscillator are fixtures.
// These tests do not attest a physical phone, an authenticated call or a model task.
test.use({video:'on'});
test.setTimeout(120000);
const pilotPath = '/?dev=plush-pilot&lang=fr';
const galleryPath = '/?dev=gallery&embed=1&section=chat&test=1&lang=fr';
const hostOf = page => page.getByTestId('plush-pilot-canvas');
const diagnostics = page => hostOf(page).evaluate(el => el.getPlushDiagnostics?.());

async function ready(page) {
  await expect(page.getByTestId('plush-pilot')).toHaveAttribute('data-status', 'ready', {timeout:30000});
  await expect(hostOf(page).locator('canvas')).toHaveCount(1);
  await expect.poll(async () => (await diagnostics(page))?.ready).toBe(true);
}
async function openPilot(page, reduced = false) {
  await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
  await page.goto(pilotPath, {waitUntil:'domcontentloaded'});
  await ready(page);
}
async function choose(page, kind, value) {
  const before = (await diagnostics(page)).frames;
  await page.getByTestId(`pilot-${kind}-${value}`).click();
  await page.getByTestId('pilot-stage').scrollIntoViewIfNeeded();
  await expect.poll(async () => (await diagnostics(page))[kind === 'color' ? 'colorId' : 'angle']).toBe(value);
  await expect.poll(async () => (await diagnostics(page)).frames, {timeout:15000}).toBeGreaterThan(before);
}
async function changeLevel(page, value) {
  const range = page.getByTestId('pilot-level');
  await range.evaluate((element, next) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(next));
    element.dispatchEvent(new Event('input', {bubbles:true}));
    element.dispatchEvent(new Event('change', {bubbles:true}));
  }, value);
  await expect(range).toHaveValue(String(value));
}
async function assertStaticDuringLevelChanges(page, mode) {
  await expect.poll(async () => (await diagnostics(page)).mode).toBe(mode);
  // Wait for the one repaint allowed when the preference changes, then test quiescence.
  await expect.poll(async () => {
    const before = (await diagnostics(page)).frames;
    await page.waitForTimeout(180);
    return (await diagnostics(page)).frames === before;
  }, {timeout:10000}).toBe(true);
  const before = (await diagnostics(page)).frames;
  await changeLevel(page, .1);
  await changeLevel(page, .9);
  await page.waitForTimeout(400);
  expect((await diagnostics(page)).frames).toBe(before);
  expect((await diagnostics(page)).voiceLevel).toBe(0);
}
async function showCompanion(page) {
  await page.locator('.bot-pill').click();
  await page.getByRole('menuitem', {name:'Afficher le compagnon', exact:true}).click();
  await expect(page.getByTestId('live-companion')).toBeVisible();
}

test('pilot compares the reference, renders 12 colours and four views, saves explicitly and stops motion', async ({page}, info) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({width:1440, height:1100});
  await openPilot(page);
  const stage = page.getByTestId('pilot-stage');
  const first = await diagnostics(page);
  expect(first.furStrands).toBeGreaterThan(0);
  expect(new Set(first.anchors)).toEqual(new Set(['head','face','left','right','back']));
  await stage.screenshot({path:info.outputPath('pilot-face-violet.png')});
  await page.getByTestId('pilot-compare').click();
  await expect(page.getByTestId('pilot-reference')).toBeVisible();
  await expect(page.getByTestId('pilot-reference').getByTestId('plush-portrait')).toHaveAttribute('data-plush-color', 'violet');
  await stage.screenshot({path:info.outputPath('pilot-reference-comparison.png')});
  await page.getByTestId('pilot-compare').click();

  const colourButtons = page.locator('[data-testid^="pilot-color-"]');
  await expect(colourButtons).toHaveCount(12);
  const colours = await colourButtons.evaluateAll(buttons => buttons.map(button => button.dataset.testid.slice('pilot-color-'.length)));
  expect(new Set(colours).size).toBe(12);
  for (const colour of colours) {
    await choose(page, 'color', colour);
    await expect(page.getByTestId(`pilot-color-${colour}`)).toHaveAttribute('aria-pressed', 'true');
    if (['mint','cherry','pearl','charcoal'].includes(colour)) {
      await stage.screenshot({path:info.outputPath(`pilot-colour-${colour}.png`)});
    }
  }
  await choose(page, 'color', 'violet');
  for (const angle of ['threeQuarter','side','back','front']) {
    await choose(page, 'angle', angle);
    await stage.screenshot({path:info.outputPath(`pilot-view-${angle}.png`)});
  }
  await page.getByTestId('pilot-color-rose').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pilot-color-rose')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('sklubot.plush.pilot.color.v1'))).toBeNull();
  await page.getByTestId('pilot-save').click();
  await page.reload({waitUntil:'domcontentloaded'});
  await ready(page);
  await expect.poll(async () => (await diagnostics(page)).colorId).toBe('rose');

  const box = await hostOf(page).boundingBox();
  await page.mouse.move(box.x + box.width * .78, box.y + box.height * .25);
  await expect.poll(async () => (await diagnostics(page)).gaze[0], {timeout:15000}).toBeGreaterThan(.2);
  const touch = page.getByRole('button', {name:'Toucher le compagnon', exact:true});
  await touch.focus(); await page.keyboard.press('Space');
  await stage.screenshot({path:info.outputPath('pilot-keyboard-touch.png')});
  await page.getByTestId('pilot-state-speaking').click();
  await changeLevel(page, .8);
  await stage.scrollIntoViewIfNeeded();
  await expect.poll(async () => (await diagnostics(page)).voiceLevel, {timeout:15000}).toBeGreaterThan(.65);
  await page.getByTestId('pilot-pause').click();
  await assertStaticDuringLevelChanges(page, 'paused');
  await expect(touch).toBeDisabled();
  await page.getByTestId('pilot-pause').click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await assertStaticDuringLevelChanges(page, 'reduced-motion');
  await expect(touch).toBeDisabled();
  await page.screenshot({path:info.outputPath('pilot-desktop-controls.png'), fullPage:true});
  expect(errors).toEqual([]);
});

test.describe('mobile pilot', () => {
  test.use({viewport:{width:390,height:844}, hasTouch:true, isMobile:true});
  test('fits 390 px, keeps touch targets and switches colour by touch', async ({page}, info) => {
    await openPilot(page);
    expect((await diagnostics(page)).lod).toBe('compact');
    await page.getByRole('button', {name:'Toucher le compagnon', exact:true}).tap();
    await page.getByTestId('pilot-color-turquoise').tap();
    await page.getByTestId('pilot-stage').scrollIntoViewIfNeeded();
    await expect.poll(async () => (await diagnostics(page)).colorId).toBe('turquoise');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const targets = await page.locator('[data-testid^="pilot-color-"], [data-testid^="pilot-angle-"], [data-testid^="pilot-state-"], [data-testid="pilot-save"], [data-testid="pilot-pause"], [data-testid="pilot-compare"]').evaluateAll(buttons =>
      buttons.map(button => {const r = button.getBoundingClientRect(); return {id:button.dataset.testid,width:r.width,height:r.height};}));
    expect(targets.filter(target => target.width < 43.9 || target.height < 43.9)).toEqual([]);
    await page.screenshot({path:info.outputPath('pilot-mobile-390.png'), fullPage:true});
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(page.getByRole('button', {name:'Toucher le compagnon', exact:true})).toBeDisabled();
    await expect.poll(async () => (await diagnostics(page)).mode).toBe('reduced-motion');
  });
});

test('WebGL context loss releases the old renderer and Retry creates exactly one canvas', async ({page}, info) => {
  await page.setViewportSize({width:1280,height:1000});
  await openPilot(page, true);
  await hostOf(page).evaluate(el => {window.__lostPilotDiagnostics = el.getPlushDiagnostics;});
  const canLoseContext = await hostOf(page).locator('canvas').evaluate(canvas => {
    const gl = canvas.getContext('webgl2');
    const extension = gl?.getExtension('WEBGL_lose_context');
    if (!extension) return false;
    extension.loseContext(); return true;
  });
  expect(canLoseContext).toBe(true);
  await expect(page.getByTestId('plush-pilot')).toHaveAttribute('data-status', 'fallback');
  await expect(hostOf(page).locator('canvas')).toHaveCount(0);
  await expect(page.getByTestId('plush-pilot').getByTestId('plush-portrait')).toBeVisible();
  expect(await page.evaluate(() => window.__lostPilotDiagnostics().disposed)).toBe(true);
  await page.getByTestId('pilot-stage').screenshot({path:info.outputPath('pilot-webgl-fallback.png')});
  await page.getByRole('button', {name:'Réessayer la 3D', exact:true}).click();
  await ready(page);
  expect((await diagnostics(page)).canvasCount).toBe(1);
  await page.getByTestId('pilot-stage').screenshot({path:info.outputPath('pilot-webgl-recovered.png')});
});

test('ChatView keeps the pilot opt-in, follows its measured audio and releases resources on close', async ({page}, info) => {
  await page.setViewportSize({width:1280,height:1000});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(galleryPath, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => !!window.__galleryStore && !!document.querySelector('.bot-pill'), null, {timeout:45000});
  await showCompanion(page);
  const panel = page.getByTestId('live-companion');
  await panel.getByTestId('plush-open').click();
  const dialog = page.getByRole('dialog', {name:'Collection peluche', exact:true});
  await dialog.getByTestId('plush-shape-01').click();
  await dialog.getByTestId('plush-color-violet').click();
  await dialog.getByTestId('plush-apply').click();
  await expect(dialog).toHaveCount(0);
  await expect(panel).toHaveAttribute('data-renderer-mode', 'illustrated');
  await expect(panel.locator('canvas')).toHaveCount(0);
  await panel.getByTestId('plush-pilot-toggle').click();
  await ready(page);
  await expect(panel).toHaveAttribute('data-renderer-mode', 'plush3d');

  // Actual analyser samples from a silent test oscillator; no microphone or service.
  await page.evaluate(async () => {
    const voice = await import('/src/lib/voiceLevel.ts');
    const {createAudioLevelSource} = await import('/src/lib/audioLevel.ts');
    const ctx = new AudioContext(), oscillator = ctx.createOscillator(), gain = ctx.createGain();
    const analyser = ctx.createAnalyser(), mute = ctx.createGain();
    analyser.fftSize = 1024; gain.gain.value = 0; mute.gain.value = 0;
    oscillator.connect(gain); gain.connect(analyser); analyser.connect(mute); mute.connect(ctx.destination);
    await ctx.resume(); oscillator.start();
    voice.voiceAudioStarted(createAudioLevelSource(analyser));
    const store = window.__galleryStore, s = store.getState(), botId = s.selectedId;
    window.__pilotAudioFixture = {ctx,oscillator,gain,voice,botId};
    store.setState({call:{botId,status:'live',error:null,muted:false,speaking:true,listening:false,
      startedAt:Date.now(),lines:[],pipeline:'server',bargedAt:null}});
  });
  try {
    await expect(panel).toContainText('Audio mesuré');
    await expect.poll(async () => (await diagnostics(page)).state).toBe('speaking');
    await expect.poll(async () => (await diagnostics(page)).voiceLevel).toBeLessThan(.05);
    await page.evaluate(() => {window.__pilotAudioFixture.gain.gain.value = .45;});
    await expect.poll(async () => (await diagnostics(page)).voiceLevel, {timeout:15000}).toBeGreaterThan(.6);
    await panel.screenshot({path:info.outputPath('pilot-chat-measured-audio.png')});
    await page.evaluate(() => {
      const store = window.__galleryStore, s = store.getState();
      store.setState({call:{...s.call,botId:'another-bot'}});
    });
    await expect(panel).not.toContainText('Audio mesuré');
    await expect.poll(async () => (await diagnostics(page)).voiceLevel, {timeout:15000}).toBeLessThan(.005);
    await expect.poll(async () => (await diagnostics(page)).state).toBe('idle');
    await hostOf(page).evaluate(el => {window.__closedPilotDiagnostics = el.getPlushDiagnostics;});
    await panel.getByRole('button', {name:'Fermer', exact:true}).click();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.__closedPilotDiagnostics().disposed)).toBe(true);
    const closed = await page.evaluate(() => window.__closedPilotDiagnostics().frames);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__closedPilotDiagnostics().frames)).toBe(closed);
    await showCompanion(page);
    await expect(panel).toHaveAttribute('data-renderer-mode', 'illustrated');
    await expect(panel.getByTestId('plush-portrait')).toHaveAttribute('data-plush-shape', '01');
    await expect(panel.locator('canvas')).toHaveCount(0);
    await panel.getByTestId('plush-pilot-toggle').click(); await ready(page);
    await expect(panel.locator('canvas')).toHaveCount(1);
  } finally {
    await page.evaluate(async () => {
      const fixture = window.__pilotAudioFixture;
      if (fixture) {fixture.voice.voiceStopped(); fixture.oscillator.stop(); await fixture.ctx.close(); delete window.__pilotAudioFixture;}
      window.__galleryStore.setState({call:null});
    });
  }
});
