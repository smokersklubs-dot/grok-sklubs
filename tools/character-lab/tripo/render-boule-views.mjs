#!/usr/bin/env node
// Renders the PR #90 procedural Boule 01 (web/src/components/plush3d) at four yaw angles, transparent background,
// as SILHOUETTE GUIDES for the Tripo multiview drafts. Nothing is sent anywhere; no paid API.
//
//   node tools/character-lab/tripo/render-boule-views.mjs <output-dir> [colorId=violet] [size=1024]
//
// The renderer only offers front / threeQuarter / side (-90°) / back. For this capture only, an esbuild plugin adds a
// fifth entry `sideOpposite` (+90°) to its ANGLES table in memory; the repository file is not modified.
// Camera convention (Tripo's documentation does not define one, see docs/TRIPO-PRODUCTION.md):
//   left  = camera moved 90° to the viewer's left  → the side of the raised (waving) arm   → model yaw +90°
//   right = camera moved 90° to the viewer's right → the side of the resting arm           → model yaw −90°
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, '../../..');
const out = resolve(process.argv[2] ?? resolve(here, 'boule-01/render-guides'));
const colorId = process.argv[3] ?? 'violet';
const size = Number(process.argv[4] ?? 1024);
const require = createRequire(resolve(repository, 'web/package.json'));
const { build } = require('esbuild');
const { chromium } = createRequire(resolve(repository, 'package.json'))('playwright');

const patchAngles = {
  name: 'boule-capture-angles',
  setup(b) {
    b.onLoad({ filter: /boule-renderer\.mjs$/ }, async (args) => {
      const { readFile } = await import('node:fs/promises');
      const src = await readFile(args.path, 'utf8');
      const patched = src.replace("side: -Math.PI / 2,", "side: -Math.PI / 2, sideOpposite: Math.PI / 2,");
      if (patched === src) throw new Error('ANGLES table not found: renderer changed, update the capture script');
      return { contents: patched, loader: 'js' };
    });
  },
};
const entry = `import { createBouleRenderer } from ${JSON.stringify(resolve(repository, 'web/src/components/plush3d/boule-renderer.mjs'))};
window.__render = (angle, colorId) => new Promise((ok, ko) => {
  const host = document.getElementById('host'); host.innerHTML = '';
  const r = createBouleRenderer(host, { colorId, angle, reducedMotion: true, state: 'idle', onError: ko,
    onReady: () => setTimeout(() => ok(r.getDiagnostics()), 600) });
  window.__r = r;
});`;
const bundle = await build({ stdin: { contents: entry, resolveDir: repository, loader: 'js' }, bundle: true, write: false, format: 'iife', platform: 'browser', plugins: [patchAngles], logLevel: 'silent' });
const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}#host{width:${size}px;height:${size}px}</style><div id="host"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`;
const page = resolve(tmpdir(), `sklubot-boule-capture-${process.pid}.html`);
await writeFile(page, html);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const tab = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await tab.goto(`file://${page}`);
  const shots = { front: 'front', left: 'sideOpposite', back: 'back', right: 'side' };
  const report = {};
  for (const [view, angle] of Object.entries(shots)) {
    const diag = await tab.evaluate(([a, c]) => window.__render(a, c), [angle, colorId]);
    const file = resolve(out, `render-${view}.png`);
    await tab.locator('#host').screenshot({ path: file, omitBackground: true });
    report[view] = { file, angle, lod: diag.lod, furStrands: diag.furStrands, mode: diag.mode };
  }
  console.log(JSON.stringify({ colorId, size, report }, null, 2));
} finally {
  await browser.close();
  await rm(page, { force: true });
}
