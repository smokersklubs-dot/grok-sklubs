#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Usage: node tools/character-lab/scripts/build-plush-preview.mjs /absolute/output.html
// Builds the actual application renderer and Three.js into one offline HTML file.
const directory = dirname(fileURLToPath(import.meta.url));
const repository = resolve(directory, '../../..');
if (process.argv.length !== 3 || extname(process.argv[2]).toLowerCase() !== '.html') {
  console.error('Usage: node tools/character-lab/scripts/build-plush-preview.mjs <output.html>');
  process.exitCode = 2;
} else {
  const output = resolve(process.argv[2]);
  const require = createRequire(resolve(repository, 'web/package.json'));
  const { build } = require('esbuild');
  const result = await build({
    entryPoints: [resolve(directory, 'plush-preview.entry.mjs')], bundle: true, minify: true,
    write: false, format: 'iife', platform: 'browser', target: ['es2022'], legalComments: 'none',
    treeShaking: true, metafile: true, logLevel: 'silent',
  });
  const template = await readFile(resolve(directory, 'plush-preview.template.html'), 'utf8');
  const threeLicensePath = resolve(dirname(require.resolve('three')), '../LICENSE');
  const license = await readFile(threeLicensePath, 'utf8');
  const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = template.replace('__THREE_LICENSE__', license.replace(/--/g, '—')).replace('__PLUSH_SCRIPT__', code);
  if (html.includes('__PLUSH_SCRIPT__') || html.includes('__THREE_LICENSE__')) throw new Error('Unresolved template placeholder');
  if (/<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=|<img\b[^>]*\bsrc\s*=/i.test(html)) {
    throw new Error('An external asset tag was unexpectedly included');
  }
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, 'utf8');
  console.log(JSON.stringify({ output, bytes: Buffer.byteLength(html),
    sha256: createHash('sha256').update(html).digest('hex'), bundledInputs: Object.keys(result.metafile.inputs).length,
    renderer: 'web/src/components/plush3d/boule-renderer.mjs', networkAssets: 0 }, null, 2));
}
