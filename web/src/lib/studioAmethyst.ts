/**
 * Native motion poster, inspired by Amethyst (Final Phase, MIT, docs/AMETHYST-LICENSE.txt).
 * No asset loading, network, DOM or animation clock: a seek draws exactly the requested frame.
 */
type Pen = CanvasRenderingContext2D;
type Point = [number, number, number];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const rise = (x: number) => 1 - (1 - clamp(x)) ** 3;
const tau = Math.PI * 2;

export function posterWords(text: string, p: number) {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  const pages = Math.max(1, Math.ceil(tokens.length / 6));
  const position = clamp(p) * pages;
  const page = Math.min(pages - 1, Math.floor(position));
  const words = tokens.slice(Math.round(page * tokens.length / pages), Math.round((page + 1) * tokens.length / pages));
  // Preserve word order. Punctuation alone should never win the display line.
  const length = (word: string) => word.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const key = words.reduce((best, word, i) => length(word) > length(words[best]) ? i : best, 0);
  return { before: words.slice(0, key).join(" "), display: words[key] ?? "", after: words.slice(key + 1).join(" "), phase: position - page };
}

// Project a spinning, brilliant-cut solid. Rotate before projecting and paint the far
// facets first so the back of the stone remains visible through the translucent front.
function jewel(c: Pen, x: number, y: number, size: number, angle: number, night: boolean) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.rotate(-.16 + .07 * Math.sin(angle));
  const tilt = -.39 + .12 * Math.sin(angle * 2);
  const point = (r: number, y: number, i: number): Point => {
    const a = angle + tau * i / 10;
    const z = r * Math.sin(a) * Math.cos(tilt) + y * Math.sin(tilt);
    const scale = 3.9 / (3.9 - z);
    return [scale * r * Math.cos(a), scale * (y * Math.cos(tilt) - r * Math.sin(a) * Math.sin(tilt)), z];
  };
  const tip = point(0, .88, 0);
  const faces: Point[][] = [];
  const top: Point[] = [];
  for (let i = 0; i < 10; i++) {
    const a = point(.97, -.15, i), b = point(.97, -.15, i + 1);
    const d = point(.61, -.52, i + .5);
    top.push(d);
    faces.push([a, b, d], [a, d, point(.61, -.52, i - .5)], [a, b, tip]);
  }
  faces.push(top);
  const depth = (f: Point[]) => f.reduce((n, a) => n + a[2], 0) / f.length;
  for (const f of faces.sort((a, b) => depth(a) - depth(b))) {
    const [a, b, d] = f;
    const light = (a[0] + b[0] + d[0]) / 3;
    const shine = Math.cos(8 * light - angle);
    const g = c.createLinearGradient(a[0], a[1], d[0], d[1]);
    g.addColorStop(0, shine > .65 ? "#ffffff" : "#c2a5ff");
    g.addColorStop(.52, shine > .4 ? "#b184ff" : "#6626de");
    g.addColorStop(1, shine > 0 ? "#47158c" : "#250454");
    c.beginPath();
    c.moveTo(a[0], a[1]);
    for (const [px, py] of f.slice(1)) c.lineTo(px, py);
    c.closePath();
    c.globalAlpha = depth(f) < 0 ? .48 : .82;
    c.fillStyle = g;
    c.fill();
    c.lineWidth = .006;
    c.strokeStyle = night ? "#fff6ff" : "#efe5ff";
    c.stroke();
  }
  c.restore();
}

// A second pose, with two interlocking glass rings. Project and sort small
// quadrilateral faces of both tori together, including their crossing.
function links(c: Pen, x: number, y: number, r: number, p: number) {
  const mesh: { pts: Point[]; depth: number; light: number }[] = [];
  const tilt = .37 + .31 * Math.sin(p * 4);
  for (const sign of [-1, 1]) {
    const ring = (a: number, b: number): Point => {
      const t = (sign === 1 ? Math.PI / 2 : 0) - tilt;
      const radius = .52 + .154 * Math.cos(b);
      const dx = radius * Math.cos(a) + sign * .315;
      const dy = radius * Math.sin(a), dz = .154 * Math.sin(b);
      return [dx, dy * Math.cos(t) - dz * Math.sin(t), dy * Math.sin(t) + dz * Math.cos(t)];
    };
    const du = tau / 48, dv = tau / 12;
    for (let i = 0; i < 48; i++) for (let j = 0; j < 12; j++) {
      const a = i * du, b = j * dv;
      const pts = [ring(a,b),ring(a+du,b),ring(a+du,b+dv),ring(a,b+dv)];
      const depth = pts.reduce((sum, pt) => sum + pt[2], 0) / 4;
      const light = Math.cos(2 * b + 1.4 * Math.sin(a) + sign * tilt * 3);
      mesh.push({ pts, depth, light });
    }
  }
  c.save();
  c.translate(x,y); c.scale(r,r); c.rotate(-.56 + .25 * Math.sin(p * 3));
  c.lineWidth = .004;
  for (const f of mesh.sort((a,b) => a.depth - b.depth)) {
    c.beginPath();
    for (const [px,py] of f.pts) c.lineTo(px,py);
    c.closePath();
    const l = 52 + f.light * 30 + f.depth * 15 + Math.max(0, f.light - .9) * 145;
    c.strokeStyle = c.fillStyle = "hsl(" + (266 + f.depth * 16) + " 94% " + l + "%)";
    c.fill(); c.stroke();
  }
  c.restore();
}

function star(c: Pen, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  c.fillStyle = "white";
  c.beginPath();
  c.moveTo(0, -r);
  for (let i = 0; i < 4; i++) {
    c.quadraticCurveTo(0, 0, r, 0);
    c.rotate(Math.PI / 2);
  }
  c.fill();
  c.restore();
}

export function posterBackground(c: Pen, w: number, h: number, p: number, index: number, withMedia: boolean) {
  const night = index % 3 === 1;
  const wide = w > h * 1.18;
  const x = w * (wide ? .745 : .5), y = h * (wide ? .5 : .627);
  const unit = Math.min(w, h);
  const bg = c.createLinearGradient(0, 0, w * .23, h);
  bg.addColorStop(0, night ? "#170a3a" : "#faf6ff");
  bg.addColorStop(.58, night ? "#5121a8" : "#e8d4fc");
  bg.addColorStop(1, night ? "#8f52ed" : "#dcb8f7");
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.save();
  c.beginPath();
  c.rect(0, y - unit * .24, w, unit * .48);
  c.clip();
  const gap = unit * .08;
  c.strokeStyle = night ? "#ffffff36" : "#7027b43a";
  c.lineWidth = Math.max(.7, unit / 850);
  c.setLineDash([unit * .005, unit * .006]);
  c.beginPath();
  for (let i = -16; i <= 16; i++) {
    c.moveTo(x + gap * i, 0); c.lineTo(x + gap * i, h);
    c.moveTo(0, y + gap * i); c.lineTo(w, y + gap * i);
  }
  c.stroke();
  c.restore();
  const r = Math.min(w * (wide ? .18 : .35), h * (wide ? .335 : .212));
  if (!withMedia) {
    const entry = rise(p * 3.8);
    const glow = c.createRadialGradient(x, y, 0, x, y, r * 1.6);
    glow.addColorStop(0, "#ffffffd0"); glow.addColorStop(1, "#ffffff00");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    const floor = y + r * 1.1;
    const shadow = c.createRadialGradient(x, floor, 0, x, floor, r * .8);
    shadow.addColorStop(0, "#43098560"); shadow.addColorStop(1, "#43098500");
    c.save();
    c.translate(x, floor); c.scale(1, .14); c.translate(-x, -floor);
    c.fillStyle = shadow; c.fillRect(x - r, floor - r, 2 * r, 2 * r);
    c.restore();
    const cy = y + r * (1.5 * (1 - entry) - .07 * Math.sin(tau * p));
    const scale = r * (.58 + .42 * entry);
    if (night) links(c, x, cy, scale, p);
    else if (index % 3 === 2) {
      // Satellites rotate at different speeds on a tilted orbit.
      const a = p * 1.55 - 1.2;
      for (const i of [0, 1, 2].sort((a1,b1) => Math.sin(a + tau * a1 / 3) - Math.sin(a + tau * b1 / 3))) {
        const t = a + tau * i / 3;
        jewel(c, x + .62 * scale * Math.cos(t), cy + scale * (.47 * Math.sin(t) - .22 * Math.cos(t)),
          scale * (.46 + .12 * Math.sin(t)), p * (1.3 + i * .38) + i, false);
      }
    } else jewel(c, x, cy, scale, p * 1.68 + index * .43, night);
    star(c, x + .64 * r, cy - .5 * r, r * (.12 + .10 * Math.cos(tau * p)));
    star(c, x - .9 * r, cy + .19 * r, r * (.09 - .07 * Math.cos(tau * p)));
  }
  return { x: x - r * 1.1, y: y - r, w: r * 2.2, h: r * 2 };
}

/** A separate title pass keeps captions, explicit title styles and overlays editable. */
export function posterTitle(c: Pen, text: string, w: number, h: number, p: number, index: number, seconds: number, fade: number, last: boolean) {
  const { before, display, after, phase } = posterWords(text, p);
  const wide = w > h * 1.18, night = index % 3 === 1;
  const x = w * (wide ? .267 : .5), y = h * (wide ? .46 : .263);
  const width = w * (wide ? .425 : .87);
  c.save();
  c.textAlign = "center"; c.textBaseline = "middle";
  const setFont = (size: number) => { c.font = "italic 700 " + size + "px Georgia,'Times New Roman',serif"; };
  const title = display.toUpperCase();
  const max = Math.min(width * .32, h * .157);
  setFont(max);
  const size = max * Math.min(1, width * .95 / Math.max(1, c.measureText(title).width));
  setFont(size);
  const gradient = c.createLinearGradient(0, y - size * .5, 0, y + size * .55);
  gradient.addColorStop(0, night ? "#fff" : "#b673f7");
  gradient.addColorStop(.72, night ? "#eedbff" : "#6423ca");
  gradient.addColorStop(1, night ? "#c29df8" : "#370779");
  c.fillStyle = gradient;
  c.globalAlpha = fade;
  c.save();
  c.beginPath();
  c.rect(x - width * .57, 0, width * 1.14 * rise(phase * 3.35), h);
  c.clip();
  c.fillText(title, x, y + size * .14 * (1 - rise(phase * 4)));
  c.restore();
  const small = Math.min(width * .067, h * .039);
  c.font = "500 " + small + "px system-ui,sans-serif";
  c.fillStyle = night ? "#faf5ff" : "#341653";
  for (const [i, line] of [before, after].entries()) {
    const strength = rise((phase - i * .12) * 5);
    c.globalAlpha = fade * strength;
    const dy = (i ? 1 : -1) * (size * .53 + small * .98);
    c.fillText(line, x, y + dy + (1 - strength) * small * .5, width);
  }
  // Fade through a soft wash at internal cuts, never blank out the final frame.
  const wash = Math.max(index ? 1 - p * seconds / .23 : 0, last ? 0 : 1 - (1 - p) * seconds / .14);
  if (wash > 0) {
    c.globalAlpha = wash * fade * .78;
    c.fillStyle = "white";
    c.fillRect(0, 0, w, h);
  }
  c.restore();
}
