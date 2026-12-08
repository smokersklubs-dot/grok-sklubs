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
  const reference = await readFile(resolve(repository, 'web/public/companions/plush/boule-original-reference.png'));
  const referenceData = `data:image/png;base64,${reference.toString('base64')}`;
  const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  if (template.split('__PLUSH_REFERENCE_DATA__').length !== 2) throw new Error('Expected exactly one original reference');
  const html = template.replace('__THREE_LICENSE__', license.replace(/--/g, '—'))
    .replace('__PLUSH_REFERENCE_DATA__', referenceData).replace('__PLUSH_SCRIPT__', code);
  if (/__(?:PLUSH_SCRIPT|THREE_LICENSE|PLUSH_REFERENCE_DATA)__/.test(html)) throw new Error('Unresolved template placeholder');
  // Only the exact embedded original is allowed as an image asset; all script/link URLs are forbidden.
  for (const match of html.matchAll(/<(script|link|img|image)\b[^>]*?\b(src|href)\s*=\s*(["'])(.*?)\3/gi)) {
    if (!['img', 'image'].includes(match[1].toLowerCase()) || match[4] !== referenceData) {
      throw new Error('An external or unexpected asset tag was included');
    }
  }
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, 'utf8');
  console.log(JSON.stringify({ output, bytes: Buffer.byteLength(html),
    sha256: createHash('sha256').update(html).digest('hex'), bundledInputs: Object.keys(result.metafile.inputs).length,
    renderer: 'web/src/components/plush3d/boule-renderer.mjs', networkAssets: 0,
    reference: { source: 'web/public/companions/plush/boule-original-reference.png', bytes: reference.byteLength,
      sha256: createHash('sha256').update(reference).digest('hex'), viewBox: '60 80 460 430' } }, null, 2));
}
