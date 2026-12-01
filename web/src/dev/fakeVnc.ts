/**
 * A fake remote screen for the dev gallery and the browser tests (web/scripts/touch-screen.test.mjs): an RFB server
 * (RFC 6143, version 3.8, no authentication, raw encoding) living in the page, handed to the real noVNC client as a raw
 * channel with the WebSocket shape (noVNC docs/API.md, `urlOrChannel`). Development only, never in the app's bundle
 * (imported by the gallery alone).
 *
 * The screen is a drawn desktop (a browser window with numbered buttons); every pointer and key message noVNC sends is
 * logged on `window.__vnc` in remote pixels, and a click draws a cross where it landed on the remote picture, so a
 * screenshot shows where the remote computer received it.
 */

export type VncLog = {
  pointer: { mask: number; x: number; y: number }[];
  keys: { down: boolean; keysym: number }[];
  encodings: number[];
  opened: number;
  closed: number;
};

declare global {
  interface Window { __vnc?: VncLog }
}

const W = 1280, H = 800;

function drawDesktop(): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2b3a55"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#1c2433"; g.fillRect(0, H - 36, W, 36); // task bar
  g.fillStyle = "#f4f5f7"; g.fillRect(60, 40, W - 120, H - 110); // browser window
  g.fillStyle = "#dfe3ea"; g.fillRect(60, 40, W - 120, 64);
  g.fillStyle = "#fff"; g.fillRect(150, 56, W - 300, 32);
  g.fillStyle = "#57606f"; g.font = "18px sans-serif"; g.fillText("https://exemple.test/formulaire", 165, 78);
  g.fillStyle = "#1c2433"; g.font = "bold 30px sans-serif"; g.fillText("Écran de test — 1280 × 800", 100, 160);
  // A grid of small numbered buttons: tiny targets, as on a real page.
  g.font = "14px sans-serif";
  for (let row = 0; row < 8; row++) for (let col = 0; col < 12; col++) {
    const x = 100 + col * 90, y = 200 + row * 60, n = row * 12 + col + 1;
    g.fillStyle = "#5b8def"; g.fillRect(x, y, 72, 36);
    g.fillStyle = "#fff"; g.fillText(String(n), x + 26, y + 23);
  }
  g.strokeStyle = "#ffcc00"; g.lineWidth = 2;
  for (let x = 0; x < W; x += 160) { g.beginPath(); g.moveTo(x + 0.5, H - 36); g.lineTo(x + 0.5, H); g.stroke(); }
  return g.getImageData(0, 0, W, H).data;
}

const u16 = (v: number) => [(v >> 8) & 255, v & 255];
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const PIXEL_FORMAT = [32, 24, 0, 1, ...u16(255), ...u16(255), ...u16(255), 0, 8, 16, 0, 0, 0];

/** A raw channel that speaks RFB to noVNC: `new RFB(target, createFakeVnc())`. */
export function createFakeVnc(): object {
  const log: VncLog = window.__vnc ?? { pointer: [], keys: [], encodings: [], opened: 0, closed: 0 };
  window.__vnc = log;
  const fb = drawDesktop();
  let state: "version" | "security" | "init" | "normal" = "version";
  let buf = new Uint8Array(0);
  let wanted = false; // noVNC asked for an update we have not sent yet
  let firstSent = false;
  let lastMask = 0;
  const dirty: { x: number; y: number; w: number; h: number }[] = [];

  const ch = {
    binaryType: "arraybuffer",
    protocol: "",
    readyState: "connecting",
    onopen: null as null | (() => void),
    onmessage: null as null | ((e: { data: ArrayBuffer }) => void),
    onclose: null as null | ((e: { code: number; reason: string; wasClean: boolean }) => void),
    onerror: null as null | ((e: unknown) => void),
    send(data: ArrayBuffer | Uint8Array) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const next = new Uint8Array(buf.length + bytes.length);
      next.set(buf); next.set(bytes, buf.length);
      buf = next;
      parse();
    },
    close() {
      if (ch.readyState === "closed") return;
      ch.readyState = "closed";
      log.closed++;
      setTimeout(() => ch.onclose?.({ code: 1000, reason: "", wasClean: true }), 0);
    },
  };
  const push = (bytes: number[] | Uint8Array) => {
    if (ch.readyState !== "open") return;
    const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    setTimeout(() => ch.onmessage?.({ data: a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength) as ArrayBuffer }), 0);
  };
  const rect = (x: number, y: number, w: number, h: number) => {
    const out = new Uint8Array(12 + w * h * 4);
    out.set([...u16(x), ...u16(y), ...u16(w), ...u16(h), ...u32(0)]);
    for (let row = 0; row < h; row++) out.set(fb.subarray(((y + row) * W + x) * 4, ((y + row) * W + x + w) * 4), 12 + row * w * 4);
    return out;
  };
  const update = (rects: { x: number; y: number; w: number; h: number }[]) => {
    const parts = rects.map((r) => rect(r.x, r.y, r.w, r.h));
    const out = new Uint8Array(4 + parts.reduce((n, p) => n + p.length, 0));
    out.set([0, 0, ...u16(rects.length)]);
    let o = 4;
    for (const p of parts) { out.set(p, o); o += p.length; }
    push(out);
  };
  const flush = () => {
    if (!wanted) return;
    if (!firstSent) { firstSent = true; wanted = false; update([{ x: 0, y: 0, w: W, h: H }]); return; }
    if (dirty.length) { wanted = false; update(dirty.splice(0)); }
  };
  const cross = (cx: number, cy: number, right: boolean) => {
    const x0 = Math.max(0, cx - 10), y0 = Math.max(0, cy - 10), x1 = Math.min(W - 1, cx + 10), y1 = Math.min(H - 1, cy + 10);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (Math.abs(x - cx) > 1 && Math.abs(y - cy) > 1) continue;
      const i = (y * W + x) * 4;
      fb[i] = right ? 255 : 230; fb[i + 1] = right ? 160 : 20; fb[i + 2] = right ? 0 : 60;
    }
    dirty.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    flush();
  };
  const take = (n: number) => { const out = buf.subarray(0, n); buf = buf.slice(n); return out; };
  function parse() {
    for (;;) {
      if (state === "version") {
        if (buf.length < 12) return;
        take(12); state = "security"; push([1, 1]); // one security type: None
      } else if (state === "security") {
        if (buf.length < 1) return;
        take(1); state = "init"; push(u32(0)); // SecurityResult: OK
      } else if (state === "init") {
        if (buf.length < 1) return;
        take(1); state = "normal";
        const name = [..."Sklubot test"].map((c) => c.charCodeAt(0));
        push([...u16(W), ...u16(H), ...PIXEL_FORMAT, ...u32(name.length), ...name]);
      } else {
        if (buf.length < 1) return;
        const type = buf[0];
        const need = type === 0 ? 20 : type === 2 ? (buf.length >= 4 ? 4 + 4 * ((buf[2] << 8) | buf[3]) : 4) : type === 3 ? 10 : type === 4 ? 8 : type === 5 ? 6
          : type === 6 ? (buf.length >= 8 ? 8 + ((buf[4] << 24) | (buf[5] << 16) | (buf[6] << 8) | buf[7]) : 8) : type === 150 ? 10 : -1;
        if (need < 0) { buf = new Uint8Array(0); return; }
        if (buf.length < need) return;
        const m = take(need);
        if (type === 2) for (let i = 0; i < ((m[2] << 8) | m[3]); i++) log.encodings.push(((m[4 + i * 4] << 24) | (m[5 + i * 4] << 16) | (m[6 + i * 4] << 8) | m[7 + i * 4]) | 0);
        else if (type === 3) { wanted = true; flush(); }
        else if (type === 4) log.keys.push({ down: m[1] === 1, keysym: ((m[4] << 24) | (m[5] << 16) | (m[6] << 8) | m[7]) >>> 0 });
        else if (type === 5) {
          const mask = m[1], x = (m[2] << 8) | m[3], y = (m[4] << 8) | m[5];
          log.pointer.push({ mask, x, y });
          if ((mask & 1) && !(lastMask & 1)) cross(x, y, false);
          if ((mask & 4) && !(lastMask & 4)) cross(x, y, true);
          lastMask = mask;
        }
      }
    }
  }
  setTimeout(() => { ch.readyState = "open"; log.opened++; ch.onopen?.(); push([..."RFB 003.008\n"].map((c) => c.charCodeAt(0))); }, 20);
  return ch;
}
