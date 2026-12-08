// UV-space rasterizer: for each texel of an N x N atlas, the object-space position and face normal of the surface.
import { readFileSync, writeFileSync } from 'node:fs';
const [prefix, N0, out] = process.argv.slice(2); const N = Number(N0);
const f32 = p => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const pos = f32(prefix + '.pos'), uv = f32(prefix + '.uv');
const ib = readFileSync(prefix + '.idx'); const idx = new Uint32Array(ib.buffer, ib.byteOffset, ib.byteLength / 4);
const map = new Float32Array(N * N * 6).fill(NaN);
for (let t = 0; t < idx.length; t += 3) {
  const a = idx[t], b = idx[t + 1], c = idx[t + 2];
  const ax = uv[a * 2] * N, ay = uv[a * 2 + 1] * N, bx = uv[b * 2] * N, by = uv[b * 2 + 1] * N, cx = uv[c * 2] * N, cy = uv[c * 2 + 1] * N;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-12) continue;
  // face normal
  const ux = pos[b*3]-pos[a*3], uy = pos[b*3+1]-pos[a*3+1], uz = pos[b*3+2]-pos[a*3+2];
  const vx = pos[c*3]-pos[a*3], vy = pos[c*3+1]-pos[a*3+1], vz = pos[c*3+2]-pos[a*3+2];
  let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx; const nl = Math.hypot(nx, ny, nz) || 1; nx/=nl; ny/=nl; nz/=nl;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - .5)), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx) + .5));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - .5)), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy) + .5));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + .5, py = y + .5;
    let w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
    let w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
    let w2 = 1 - w0 - w1;
    const e = -0.02; // slight dilation to close seams
    if (w0 < e || w1 < e || w2 < e) continue;
    const o = (y * N + x) * 6;
    for (let k = 0; k < 3; k++) map[o + k] = pos[a*3+k] * w0 + pos[b*3+k] * w1 + pos[c*3+k] * w2;
    map[o+3] = nx; map[o+4] = ny; map[o+5] = nz;
  }
}
writeFileSync(out, Buffer.from(map.buffer));
let cov = 0; for (let i = 0; i < N * N; i++) if (!Number.isNaN(map[i * 6])) cov++;
console.log('coverage', (cov / N / N * 100).toFixed(1) + '%');
