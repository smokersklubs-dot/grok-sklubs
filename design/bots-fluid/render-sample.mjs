/**
 * Reproducible motion sample of the native fluid.js geometry.
 * Run: node design/bots-fluid/render-sample.mjs
 * Dependencies: Node.js, sharp, and Python 3 with Pillow.
 * sharp is resolved from CODEX_PRIMARY_RUNTIME_NODE_MODULES when provided,
 * otherwise from the local installation. Python follows
 * CODEX_PRIMARY_RUNTIME_PYTHON or the `python` command.
 * This is a sampled animation of renderMotionFrame(), not a browser recording.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BOTS, renderMotionFrame } from './fluid.js';

const require = createRequire(import.meta.url);
let sharp;
try {
  const runtime = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
  sharp = runtime ? require(require.resolve('sharp', { paths: [runtime] })) : require('sharp');
} catch {
  sharp = require('sharp');
}

const root = dirname(fileURLToPath(import.meta.url));
const output = join(root, 'generated');
const temporary = await mkdtemp(join(tmpdir(), 'fluid-bots-sample-'));
const run = promisify(execFile);
const WIDTH = 1000;
const HEIGHT = 340;
const FPS = 20;
const SECONDS = 5.6;
const FRAMES = Math.round(FPS * SECONDS);
const TAU = Math.PI * 2;
const STATES = ['curious', 'joyful', 'focused', 'idle'];
const PRESS = [
  { start: 1.25, duration: 1.35, amplitude: .078 },
  { start: .45, duration: 1.45, amplitude: .105 },
  { start: 3.5, duration: 1.15, amplitude: .045 },
  { start: 2.45, duration: 1.4, amplitude: .072 }
];

function compressionAt(seconds, pressure) {
  const u = (seconds - pressure.start) / pressure.duration;
  return u <= 0 || u >= 1 ? 0 : pressure.amplitude * Math.sin(TAU * u) * Math.sin(Math.PI * u) ** 2;
}

function frameSVG(index) {
  const fraction = index / FRAMES;
  const seconds = fraction * SECONDS;
  // Smooth forward/reverse sampling closes the loop with no contour jump.
  const sampledTime = 3.1 * (1 - Math.cos(TAU * fraction)) / 2;
  const avatars = BOTS.map((bot, column) => {
    const phase = column * 1.618 + .4;
    const blinkAge = seconds - (.85 + column * 1.13);
    const blink = blinkAge >= 0 && blinkAge < .19 ? 1 - Math.sin(blinkAge / .19 * Math.PI) ** 2 : 1;
    const gazeScale = column === 2 ? .32 : 1;
    const avatar = renderMotionFrame({
      id: bot.id,
      state: STATES[column],
      size: 240,
      time: sampledTime,
      phase,
      intensity: .75,
      gazeX: .55 * gazeScale * Math.sin(TAU * fraction + phase),
      gazeY: .26 * gazeScale * Math.sin(TAU * fraction * 2 + phase),
      compression: compressionAt(seconds, PRESS[column]),
      blink
    });
    return '<g transform="translate(' + (column * 250 + 5) + ' 30)">' + avatar + '</g>' +
      '<text x="' + (column * 250 + 125) + '" y="309" text-anchor="middle">' + bot.name + '</text>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + WIDTH + '" height="' + HEIGHT + '" viewBox="0 0 ' + WIDTH + ' ' + HEIGHT + '">' +
    '<rect width="100%" height="100%" fill="#101116"/>' +
    '<g fill="#C7C5D1" font-family="DejaVu Sans,Arial,sans-serif" font-size="18" font-weight="500">' + avatars + '</g></svg>';
}

await mkdir(output, { recursive: true });
try {
  for (let frame = 0; frame < FRAMES; frame++) {
    const png = await sharp(Buffer.from(frameSVG(frame))).png().toBuffer();
    const filename = join(temporary, String(frame).padStart(4, '0') + '.png');
    await sharp(png).toFile(filename);
    if (frame === 12) await sharp(png).toFile(join(output, 'formes-apercu.png'));
  }

  const python = String.raw`
from pathlib import Path
from PIL import Image
import hashlib, json, sys
folder, target, fps, expected = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
paths = sorted(Path(folder).glob('*.png'))
if len(paths) != expected:
    raise RuntimeError('Unexpected raster frame count')
first = Image.open(paths[0]).convert('RGB')
palette = first.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
frames = [Image.open(path).convert('RGB').quantize(palette=palette, dither=Image.Dither.NONE) for path in paths]
frames[0].save(target, save_all=True, append_images=frames[1:], loop=0,
               duration=round(1000/fps), disposal=2, optimize=False)
with Image.open(target) as animation:
    hashes = set()
    duration = 0
    for index in range(animation.n_frames):
        animation.seek(index)
        hashes.add(hashlib.sha256(animation.convert('RGB').tobytes()).hexdigest())
        duration += animation.info.get('duration', 0)
    result = {'width': animation.width, 'height': animation.height, 'frames': animation.n_frames,
              'distinct_frames': len(hashes), 'duration_ms': duration, 'bytes': Path(target).stat().st_size}
    if animation.size != (1000, 340) or len(hashes) < expected * .9:
        raise RuntimeError('Animation dimensions or distinct-frame validation failed')
    if Path(target).stat().st_size > 3000000:
        raise RuntimeError('Animation exceeds 3 MB budget')
    print(json.dumps(result))
`;
  const gif = join(output, 'formes-en-mouvement.gif');
  const result = await run(process.env.CODEX_PRIMARY_RUNTIME_PYTHON || 'python', ['-c', python, temporary, gif, String(FPS), String(FRAMES)]);
  console.log(JSON.stringify({ gif, preview: join(output, 'formes-apercu.png'), inspection: JSON.parse(result.stdout) }));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
