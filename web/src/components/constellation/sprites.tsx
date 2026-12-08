/**
 * The constellation's characters as cached images. Each look (shape, colour, face, accessory) is drawn ONCE by the real
 * character system (Character.tsx, still, at rest) in a hidden box off screen, then copied into a small canvas that the
 * constellation stamps with drawImage — so 150 bots cost 150 image draws a frame, never 150 live characters.
 *
 * How the copy works: every SVG layer of the character is cloned with its computed colours written on it (the CSS
 * variables, color-mix() and classes do not survive outside the page), the character's gradients and masks are copied
 * into each clone, and the clone is drawn as an image at the place the layer had on screen. A bot photo is drawn as is,
 * and so is a « Compagnon » (its picture, in its own colours, at the place it had on screen; character/companion.tsx).
 */
import { createRoot, type Root } from "react-dom/client";
import { Character, type CharacterBot } from "../Character";

/** The image: square, the character centred with room around it for accessories (`pad` of its size on each side). */
export interface Sprite { canvas: HTMLCanvasElement; size: number; pad: number }
export interface SpriteRequest { key: string; bot: CharacterBot & { id?: string }; size: number }

const PAD = 0.32;
const STYLE_PROPS = ["fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "stop-color", "stop-opacity", "visibility", "stroke-linecap", "stroke-linejoin"];
const cache = new Map<string, Sprite>();
const pending = new Map<string, Promise<Sprite | null>>();
let host: HTMLDivElement | null = null;
let root: Root | null = null;

function ensureHost(): Root {
  if (root && host?.isConnected) return root;
  host = document.createElement("div");
  host.className = "cst-sprite-host";
  host.setAttribute("aria-hidden", "true");
  // Placed inline too: the stylesheet comes with the lazy chunk and may land after the first batch is drawn.
  host.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;z-index:-1;pointer-events:none;contain:layout paint style";
  document.body.appendChild(host);
  root = createRoot(host);
  return root;
}

export const spriteOf = (key: string): Sprite | undefined => cache.get(key);

const CELL = { position: "absolute", left: 100, top: 100, display: "block" } as const;
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Draws the missing looks, a few at a time (so the page stays smooth), and calls `onReady` as each batch lands. */
export async function loadSprites(list: SpriteRequest[], onReady: () => void, signal?: { stop: boolean }): Promise<void> {
  const todo = [...new Map(list.filter((r) => !cache.has(r.key) && !pending.has(r.key)).map((r) => [r.key, r])).values()];
  const BATCH = 16;
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal?.stop) return;
    const batch = todo.slice(i, i + BATCH);
    const job = rasterBatch(batch);
    for (const r of batch) pending.set(r.key, job.then((m) => m.get(r.key) ?? null));
    const done = await job;
    for (const r of batch) { pending.delete(r.key); const s = done.get(r.key); if (s) cache.set(r.key, s); }
    onReady();
  }
}

async function rasterBatch(batch: SpriteRequest[]): Promise<Map<string, Sprite>> {
  const out = new Map<string, Sprite>();
  if (typeof document === "undefined") return out;
  // Never inside React's own render or effects: start from a fresh task.
  await new Promise((done) => setTimeout(done, 0));
  const r = ensureHost();
  r.render((<>{batch.map((b) => <span key={b.key} className="cst-sprite-cell" data-key={b.key} style={CELL}><Character bot={b.bot} size={b.size} state="idle" label={null} /></span>)}</>));
  for (let i = 0; i < 20 && host!.querySelectorAll(".cst-sprite-cell").length < batch.length; i++) await frame();
  await frame();
  await frame();
  for (const b of batch) {
    const cell = host!.querySelector<HTMLElement>(`[data-key="${CSS.escape(b.key)}"]`);
    const chr = cell?.firstElementChild as HTMLElement | null;
    if (!chr) continue;
    try { out.set(b.key, await rasterize(chr, b.size)); } catch { /* left to the plain dot */ }
  }
  r.render(<></>);
  return out;
}

function inlineStyles(src: Element, dst: Element): void {
  const s = getComputedStyle(src);
  const parts: string[] = [];
  for (const p of STYLE_PROPS) {
    const v = s.getPropertyValue(p);
    if (v) parts.push(`${p}:${v}`);
  }
  if (s.display === "none") parts.push("display:none");
  (dst as SVGElement).setAttribute("style", parts.join(";"));
  dst.removeAttribute("class");
  const a = src.children, b = dst.children;
  for (let i = 0; i < a.length && i < b.length; i++) inlineStyles(a[i], b[i]);
}

async function rasterize(chr: HTMLElement, size: number): Promise<Sprite> {
  for (const a of chr.getAnimations({ subtree: true })) a.cancel();
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const full = Math.ceil(size * (1 + 2 * PAD) * dpr);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = full;
  const ctx = canvas.getContext("2d")!;
  const box = chr.getBoundingClientRect();
  const ox = size * PAD * dpr, oy = size * PAD * dpr;
  const photo = chr.querySelector("img");
  if (photo && chr.classList.contains("bot-photo")) {
    await photo.decode().catch(() => undefined);
    ctx.save();
    ctx.beginPath();
    ctx.arc(ox + (size * dpr) / 2, oy + (size * dpr) / 2, (size * dpr) / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(photo, ox, oy, size * dpr, size * dpr);
    ctx.restore();
    return { canvas, size, pad: PAD };
  }
  // « Compagnons »: the plush picture itself (never recoloured), then the SVG layers (bubbles, "z"s) on top of it.
  const art = chr.querySelector<HTMLImageElement>(".cmp-art img");
  if (art) {
    await art.decode().catch(() => undefined);
    if (art.naturalWidth > 0) {
      const r = art.getBoundingClientRect();
      const s1 = (size / Math.max(1, box.width)) * dpr;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(art, ox + (r.left - box.left) * s1, oy + (r.top - box.top) * s1, r.width * s1, r.height * s1);
    }
  }
  // The character's gradients, masks and filters, with their colours resolved, for every layer to use.
  const defs = [...chr.querySelectorAll("defs")].map((d) => { const c = d.cloneNode(true) as Element; inlineStyles(d, c); return new XMLSerializer().serializeToString(c); }).join("");
  // Every layer becomes a nested <svg> at the place it had on screen, all in ONE image: one decode per look.
  const css = size * (1 + 2 * PAD);
  const layers: string[] = [];
  const ser = new XMLSerializer();
  for (const svg of [...chr.querySelectorAll("svg")].filter((x) => !x.closest(".avatar-badge"))) {
    const r = svg.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) continue;
    let alpha = 1;
    for (let el: Element | null = svg; el && el !== chr.parentElement; el = el.parentElement) {
      const st = getComputedStyle(el);
      alpha *= Number(st.opacity) || (st.opacity === "0" ? 0 : 1);
      if (st.display === "none" || st.visibility === "hidden") alpha = 0;
    }
    if (alpha <= 0.01) continue;
    const vb = (svg.getAttribute("viewBox") ?? `0 0 ${r.width} ${r.height}`).split(/[\s,]+/).map(Number);
    // Layers may draw outside their box (overflow visible): widen each by half its size on each side.
    const ex = vb[2] * 0.5, ey = vb[3] * 0.5;
    const s1 = size / Math.max(1, box.width);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    inlineStyles(svg, clone);
    clone.removeAttribute("style");
    clone.removeAttribute("focusable");
    clone.removeAttribute("aria-hidden");
    clone.setAttribute("viewBox", `${vb[0] - ex} ${vb[1] - ey} ${vb[2] + 2 * ex} ${vb[3] + 2 * ey}`);
    clone.setAttribute("x", String(size * PAD + (r.left - box.left - r.width / 2) * s1));
    clone.setAttribute("y", String(size * PAD + (r.top - box.top - r.height / 2) * s1));
    clone.setAttribute("width", String(r.width * 2 * s1));
    clone.setAttribute("height", String(r.height * 2 * s1));
    clone.setAttribute("overflow", "visible");
    if (alpha < 1) clone.setAttribute("opacity", String(alpha));
    layers.push(ser.serializeToString(clone));
  }
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${full}" height="${full}" viewBox="0 0 ${css} ${css}"><defs>${defs}</defs>${layers.join("")}</svg>`;
  const img = await loadImage(doc);
  if (img) ctx.drawImage(img, 0, 0, full, full);
  return { canvas, size, pad: PAD };
}

/** Images being decoded are held here: an Image nothing points to may be collected before it loads. */
const loading = new Set<HTMLImageElement>();
async function loadImage(svg: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  loading.add(img);
  try {
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await Promise.race([img.decode(), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 3000))]);
    return img;
  } catch {
    return null;
  } finally {
    loading.delete(img);
  }
}
