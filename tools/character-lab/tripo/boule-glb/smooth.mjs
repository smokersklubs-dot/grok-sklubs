// Flatten the sculpted smile groove (the mouth is now drawn by the shader): weighted Laplacian smoothing of the
// vertices around the painted mouth, welded by position so UV seams do not crack, then normals recomputed there.
export function smoothMouth(prim, { cx = 0.026, cy = 0.476, rx = 0.10, ry = 0.05, iterations = 40 } = {}) {
  const P = prim.getAttribute('POSITION'), Nrm = prim.getAttribute('NORMAL'), I = prim.getIndices().getArray();
  const n = P.getCount(), pos = P.getArray(), nor = Nrm.getArray();
  const key = new Map(), uid = new Int32Array(n); let u = 0;
  for (let i = 0; i < n; i++) { const k = `${pos[i*3].toFixed(6)},${pos[i*3+1].toFixed(6)},${pos[i*3+2].toFixed(6)}`; let id = key.get(k); if (id === undefined) { id = u++; key.set(k, id); } uid[i] = id; }
  const up = new Float64Array(u * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) up[uid[i]*3+k] = pos[i*3+k];
  const w = new Float64Array(u);
  for (let j = 0; j < u; j++) { const dx = (up[j*3] - cx) / rx, dy = (up[j*3+1] - cy) / ry, r = Math.hypot(dx, dy); if (up[j*3+2] < 0.18) continue; const t = Math.min(1, Math.max(0, (1 - r) / 0.35)); w[j] = t * t * (3 - 2 * t); }
  const nb = Array.from({ length: u }, () => new Set());
  for (let t = 0; t < I.length; t += 3) { const a = uid[I[t]], b = uid[I[t+1]], c = uid[I[t+2]]; if (!(w[a] || w[b] || w[c])) continue; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  let moved = 0;
  for (let it = 0; it < iterations; it++) for (const lambda of [0.5, -0.53]) {
    const next = up.slice();
    for (let j = 0; j < u; j++) { if (!w[j] || !nb[j].size) continue; const s = [0, 0, 0]; for (const q of nb[j]) for (let k = 0; k < 3; k++) s[k] += up[q*3+k]; for (let k = 0; k < 3; k++) next[j*3+k] = up[j*3+k] + lambda * w[j] * (s[k] / nb[j].size - up[j*3+k]); }
    up.set(next);
  }
  // write back + recompute normals of touched vertices (area-weighted, welded)
  const fn = new Float64Array(u * 3);
  for (let t = 0; t < I.length; t += 3) { const a = uid[I[t]], b = uid[I[t+1]], c = uid[I[t+2]]; if (!(w[a] || w[b] || w[c])) continue;
    const e1 = [0,1,2].map(k => up[b*3+k]-up[a*3+k]), e2 = [0,1,2].map(k => up[c*3+k]-up[a*3+k]);
    const cr = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) fn[v*3+k] += cr[k]; }
  for (let i = 0; i < n; i++) { const j = uid[i]; if (!w[j]) continue; moved++;
    for (let k = 0; k < 3; k++) pos[i*3+k] = up[j*3+k];
    const l = Math.hypot(fn[j*3], fn[j*3+1], fn[j*3+2]) || 1; for (let k = 0; k < 3; k++) nor[i*3+k] = fn[j*3+k] / l; }
  P.setArray(pos); Nrm.setArray(nor); return moved;
}

// Sink the sculpted eye domes (the eyes are now separate 3D spheres placed over them): vertices within `radius` of
// each eye axis move back along it by up to `depth`, so the body never pokes through an eyeball when it deforms.
export function sinkEyes(prim, eyes, { radius = 0.07, depth = 0.03 } = {}) {
  const P = prim.getAttribute('POSITION'), pos = P.getArray(); let moved = 0;
  for (const { apex, normal } of eyes) {
    const l = Math.hypot(...normal), n = normal.map(v => v / l);
    for (let i = 0; i < P.getCount(); i++) {
      const d = [pos[i*3] - apex[0], pos[i*3+1] - apex[1], pos[i*3+2] - apex[2]];
      const along = d[0]*n[0] + d[1]*n[1] + d[2]*n[2]; if (along < -0.05 || along > 0.03) continue;
      const r = Math.hypot(d[0] - along*n[0], d[1] - along*n[1], d[2] - along*n[2]); if (r > radius) continue;
      const t = Math.min(1, (radius - r) / (radius * 0.35)), w = t * t * (3 - 2 * t);
      for (let k = 0; k < 3; k++) pos[i*3+k] -= n[k] * depth * w; moved++;
    }
  }
  P.setArray(pos); return moved;
}
