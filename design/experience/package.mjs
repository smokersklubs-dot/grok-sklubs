#!/usr/bin/env node
/**
 * Packages the existing HTML/CSS/JS and five original ZOUVANE concept images.
 * No dependencies, transformations, remote fetch or image generation.
 * Usage: node design/experience/package.mjs [absolute-or-relative-output.html]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ? resolve(process.argv[2]) : join(here, 'zouvane-experience.html');
let html = await readFile(join(here, 'index.html'), 'utf8');
const css = await readFile(join(here, 'styles.css'), 'utf8');
let js = await readFile(join(here, 'app.js'), 'utf8');
const assets = ['oru-v1.png', 'vek-v1.png', 'nim-v1.png', 'tav-v1.png', 'casting-v1.png'];
for (const name of assets) {
  const original = 'identity/' + name;
  const data = await readFile(resolve(here, original));
  js = js.replaceAll(original, 'data:image/png;base64,' + data.toString('base64'));
}
html = html.replace('<link id="experience-styles" rel="stylesheet" href="styles.css">', () => '<style id="experience-styles">\n' + css + '\n</style>');
html = html.replace('<script defer src="app.js"></script>', () => '');
// A callback keeps literal $&, $\u0027 and $` sequences in application data intact.
// Passing JavaScript as a replacement string interprets those sequences as substitutions.
// Preview hosts may inject markup before literal body/html closers, even inside script strings.
// Escaping the slash is a JavaScript identity escape, preserving exported document contents.
const inlineJS = js.replace(/<\//g, () => '<\\/');
html = html.replace('</body>', () => '<script>\n' + inlineJS + '\n</script>\n</body>');
await mkdir(dirname(out), { recursive: true });
await writeFile(out, html);
console.log('Autonomous prototype: ' + out + ' (' + Buffer.byteLength(html) + ' bytes)');
