'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const dir = path.join(__dirname, '../src/renderer');
const url = pathToFileURL(path.join(dir, 'index.html')).href;
const dictionary = require('../src/main/i18n').strings('fr');
const base = { view:'setup', suggestedServer:'https://example.test', status:'idle', bots:[], folders:[] };
async function probe(t, init) {
  const browser = await chromium.launch({headless:true}); t.after(() => browser.close());
  const page = await browser.newPage();
  if (init) await page.addInitScript(init, {dictionary, base});
  await page.goto(url); return page;
}
test('relay panel without its native bridge shows a meaningful error and a retry action', async (t) => {
  const page = await probe(t);
  await page.locator('#v-error').waitFor({state:'visible', timeout:2000});
  assert.match(await page.locator('#v-error').innerText(), /Relais n’a pas pu démarrer/);
  assert.equal(await page.locator('#btn-reload').isVisible(), true);
  assert.equal(await page.locator('#v-main').isVisible(), false);
});
test('relay panel with a rejected native state displays a recovery action, not an empty window', async (t) => {
  const page = await probe(t, ({dictionary}) => { window.relais = { i18n: async()=>({lang:'fr',dict:dictionary}), state: async()=>{ throw Error('native state unavailable'); }, onState:()=>{} }; });
  await page.locator('#v-error').waitFor({state:'visible', timeout:2000});
  assert.equal(await page.locator('#btn-reload').isVisible(), true);
  assert.equal(await page.locator('#v-main').isVisible(), false);
});
test('relay panel reaches normal setup and passes an explicit submit to the native bridge', async (t) => {
  const page = await probe(t, ({dictionary,base}) => { window.relais = { i18n: async()=>({lang:'fr',dict:dictionary}), state: async()=>base, onState:()=>{}, setServer: async(url)=>{window.__submittedServer=url;} }; });
  await page.locator('#v-setup').waitFor({state:'visible', timeout:2000});
  assert.equal(await page.locator('#v-error').isVisible(), false);
  assert.equal(await page.locator('#server').inputValue(), 'https://example.test');
  await page.locator('#setup-form button').click();
  assert.equal(await page.evaluate(()=>window.__submittedServer), 'https://example.test');
});
test('relay panel stops waiting when native initialization stalls', async (t) => {
  const browser = await chromium.launch({headless:true}); t.after(()=>browser.close());
  const page = await browser.newPage();
  await page.clock.install();
  await page.addInitScript(()=>{ window.relais={i18n:()=>new Promise(()=>{})}; });
  await page.goto(url);
  await page.locator('#v-loading').waitFor({state:'visible'});
  await page.clock.fastForward(11000);
  await page.locator('#v-error').waitFor({state:'visible'});
  assert.equal(await page.locator('#btn-reload').isVisible(), true);
});
