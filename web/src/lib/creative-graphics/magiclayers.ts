// « Magic Layers » SKLUBS: splits ONE image into several image layers, each holding a zone of similar colour on a
// transparent background. 100% local (nothing leaves the browser, no model, no cost) and deterministic. It is a colour
// separation, not a semantic cut-out: it does not "know" what a face or a product is. Pure functions, no DOM.
export const MAX_ZONES = 8, MIN_ZONES = 2;
export interface Zone { label: number; x: number; y: number; width: number; height: number; area: number; color: string; rgba: Uint8ClampedArray }
const SKIP = 255;
const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Labels every opaque pixel with the nearest of k colour centres (k-means on a sample, fixed start: same input, same output). */
export function labelPixels(px: ArrayLike<number>, w: number, h: number, k: number): { labels: Uint8Array; centers: number[][] } {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || px.length !== w * h * 4) throw Error("Invalid image data");
  k = Math.max(MIN_ZONES, Math.min(MAX_ZONES, Math.round(k)));
  const n = w * h, labels = new Uint8Array(n).fill(SKIP), opaque: number[] = [];
  // Colour centres come from solid pixels (alpha >= 16): the colour of a nearly transparent pixel is unreliable. A picture
  // made ONLY of such pixels still counts them all, so nothing visible is ever dropped.
  let minAlpha = 16;
  for (let i = 0; i < n; i++) if (px[i * 4 + 3] >= minAlpha) opaque.push(i);
  if (!opaque.length) { minAlpha = 1; for (let i = 0; i < n; i++) if (px[i * 4 + 3] >= minAlpha) opaque.push(i); }
  if (!opaque.length) return { labels, centers: [] };
  const step = Math.max(1, Math.floor(opaque.length / 6000)), sample = opaque.filter((_, j) => j % step === 0);
  const col = (i: number) => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // farthest-point start: first the sample pixel closest to the mean, then each time the one farthest from all chosen
  const mean = [0, 1, 2].map((c) => sample.reduce((s, i) => s + px[i * 4 + c], 0) / sample.length);
  let centers = [col(sample.reduce((best, i) => (d2(col(i), mean) < d2(col(best), mean) ? i : best), sample[0]))];
  while (centers.length < k) {
    let far = -1, fd = 0;
    for (const i of sample) { const d = Math.min(...centers.map((c) => d2(col(i), c))); if (d > fd) { fd = d; far = i; } }
    if (far < 0 || fd < 100) break; // the picture has fewer distinct colours than asked
    centers.push(col(far));
  }
  for (let it = 0; it < 10; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const i of sample) { const c = col(i); let b = 0, bd = Infinity; centers.forEach((m, j) => { const d = d2(c, m); if (d < bd) { bd = d; b = j; } }); sum[b][0] += c[0]; sum[b][1] += c[1]; sum[b][2] += c[2]; sum[b][3]++; }
    centers = centers.map((m, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : m));
  }
  for (const i of opaque) { const c = col(i); let b = 0, bd = Infinity; centers.forEach((m, j) => { const d = d2(c, m); if (d < bd) { bd = d; b = j; } }); labels[i] = b; }
  return { labels, centers };
}

/** Every visible pixel gets a layer. Faint pixels (alpha 1..15: soft edges, shadows, glows) join the zone of the nearest
 *  labelled pixel (a flood from the labelled ones, in pixel order: deterministic), keeping their own colour and alpha.
 *  Faint islands cut off from every labelled pixel by fully transparent ones take the nearest colour centre. */
export function claimFaint(labels: Uint8Array, px: ArrayLike<number>, w: number, h: number, centers: number[][]): void {
  const n = w * h, queue: number[] = [];
  for (let i = 0; i < n; i++) if (labels[i] !== SKIP) queue.push(i);
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head], x = p % w, y = (p - x) / w;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (labels[q] === SKIP && px[q * 4 + 3] > 0) { labels[q] = labels[p]; queue.push(q); }
    }
  }
  for (let i = 0; i < n; i++) if (labels[i] === SKIP && px[i * 4 + 3] > 0) {
    let b = 0, bd = Infinity;
    centers.forEach((m, j) => { const d = (px[i * 4] - m[0]) ** 2 + (px[i * 4 + 1] - m[1]) ** 2 + (px[i * 4 + 2] - m[2]) ** 2; if (d < bd) { bd = d; b = j; } });
    labels[i] = b;
  }
}

/** Specks (connected same-label areas under minArea pixels) join the zone around them, so layers are not confetti. */
export function absorbSpecks(labels: Uint8Array, w: number, h: number, minArea: number): void {
  const n = w * h, seen = new Uint8Array(n), stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || labels[s] === SKIP) continue;
    const lab = labels[s], comp: number[] = [], around = new Map<number, number>();
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!; comp.push(p);
      const x = p % w, y = (p - x) / w;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx, l = labels[q];
        if (l === lab) { if (!seen[q]) { seen[q] = 1; stack.push(q); } } else if (l !== SKIP) around.set(l, (around.get(l) ?? 0) + 1);
      }
    }
    if (comp.length < minArea && around.size) { const to = [...around.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]; for (const p of comp) labels[p] = to; }
  }
}

/** Splits the image into at most `k` zones, largest first (the back layer). Layers partition ALL visible pixels (alpha > 0) exactly: nothing disappears. */
export function magicZones(px: ArrayLike<number>, w: number, h: number, k = 5): Zone[] {
  const { labels, centers } = labelPixels(px, w, h, k);
  absorbSpecks(labels, w, h, Math.max(4, Math.round(w * h * 0.002)));
  claimFaint(labels, px, w, h, centers);
  const out: Zone[] = [];
  centers.forEach((c, label) => {
    let minX = w, minY = h, maxX = -1, maxY = -1, area = 0;
    for (let i = 0; i < w * h; i++) if (labels[i] === label) { const x = i % w, y = (i - x) / w; area++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (!area) return;
    const zw = maxX - minX + 1, zh = maxY - minY + 1, rgba = new Uint8ClampedArray(zw * zh * 4);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const i = y * w + x;
      if (labels[i] !== label) continue;
      const o = ((y - minY) * zw + (x - minX)) * 4;
      rgba[o] = px[i * 4]; rgba[o + 1] = px[i * 4 + 1]; rgba[o + 2] = px[i * 4 + 2]; rgba[o + 3] = px[i * 4 + 3];
    }
    out.push({ label, x: minX, y: minY, width: zw, height: zh, area, color: hex(c[0], c[1], c[2]), rgba });
  });
  return out.sort((a, b) => b.area - a.area || a.label - b.label);
}

/** Where a zone lands on the page: the source layer's position and rotation (about its top-left corner) applied to the zone. */
export function placeZone(src: { x: number; y: number; width: number; height: number; rotation: number }, z: Pick<Zone, "x" | "y" | "width" | "height">, w: number, h: number) {
  const sx = src.width / w, sy = src.height / h, a = (src.rotation * Math.PI) / 180, ox = z.x * sx, oy = z.y * sy;
  return { x: src.x + ox * Math.cos(a) - oy * Math.sin(a), y: src.y + ox * Math.sin(a) + oy * Math.cos(a), width: Math.max(1, z.width * sx), height: Math.max(1, z.height * sy), rotation: src.rotation };
}
