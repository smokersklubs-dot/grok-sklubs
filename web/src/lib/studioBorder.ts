/** Sample the source, excluding titles, the foreground subject and the composited backdrop.
 * A weak consensus leaves the current key untouched. No frame is uploaded or saved. */
export function sampleBorder(source: CanvasImageSource | undefined): string | undefined {
  if (!source) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  try {
    ctx.drawImage(source, 0, 0, 32, 32);
    const d = ctx.getImageData(0, 0, 32, 32).data;
    const points: number[] = [];
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const i = 4 * (y * 32 + x);
      if ((x === 0 || y === 0 || x === 31 || y === 31) && d[i + 3] > 240) points.push(i);
    }
    let best: number[] = [];
    for (const p of points) {
      const group = points.filter(i => (d[i] - d[p]) ** 2 + (d[i+1] - d[p+1]) ** 2 + (d[i+2] - d[p+2]) ** 2 < 38 ** 2);
      if (group.length > best.length) best = group;
    }
    if (best.length < 72) return;
    return "#" + [0,1,2].map(c => Math.round(best.reduce((s,i) => s + d[i+c], 0) / best.length).toString(16).padStart(2, "0")).join("");
  } catch { return; }
}
