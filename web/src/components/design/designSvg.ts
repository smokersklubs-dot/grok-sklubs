/**
 * Design Studio (DS02) — the ONE drawing of a design: the same file is kept byte for byte in
 * server/src/design-svg.ts (exports: PNG, SVG, PDF, HTML, PPTX) and web/src/components/design/designSvg.ts (the live
 * canvas and the thumbnails), so what the owner sees is what is exported (server/test/design-studio.test.ts checks that
 * both copies are identical). Self-contained on purpose: no import, plain TypeScript.
 *
 * Every value written into the markup is either a number (rounded), a colour already checked by design-doc.ts (or the
 * web model), or text escaped here. Images are data: URLs of PNG, JPEG or WebP only, so an exported SVG never fetches
 * anything.
 */
export type DesignNodeType = "rect" | "ellipse" | "text" | "image" | "line" | "polygon";
export type DesignAnim = "none" | "fade" | "rise" | "zoom" | "spin" | "pulse";
export interface DesignNode {
  id: string; type: DesignNodeType; name: string;
  x: number; y: number; w: number; h: number; rotation: number; opacity: number;
  fill: string; fill2?: string; gradientAngle?: number; stroke: string; strokeWidth: number; radius: number;
  text?: string; fontSize?: number; fontFamily?: string; fontWeight?: number; align?: "start" | "middle" | "end"; lineHeight?: number;
  src?: string; sides?: number; hidden?: boolean; locked?: boolean;
  anim?: DesignAnim; animDelay?: number; animDuration?: number;
}
export interface DesignPage { id: string; name: string; background: string; nodes: DesignNode[] }
export interface DesignDocData { v: 1; width: number; height: number; pages: DesignPage[] }

const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
export const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const paint = (c: string) => (c === "transparent" || c === "" ? "none" : c);
const idOf = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

/** Lines of a text block: the author's line breaks, then words wrapped to the box width (approximate glyph width). */
export function wrapText(text: string, width: number, fontSize: number): string[] {
  const max = Math.max(1, Math.floor(width / (fontSize * 0.56)));
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (next.length > max && line) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** Where a node sits: its position and its rotation around its own centre. */
export function nodeTransform(node: DesignNode): string {
  const r = n(node.rotation);
  return `translate(${n(node.x)} ${n(node.y)})${r ? ` rotate(${r} ${n(node.w / 2)} ${n(node.h / 2)})` : ""}`;
}

function polygonPoints(w: number, h: number, sides: number): string {
  const k = Math.max(3, Math.min(12, Math.round(sides)));
  const pts: string[] = [];
  for (let i = 0; i < k; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / k;
    pts.push(`${n(w / 2 + (w / 2) * Math.cos(a))},${n(h / 2 + (h / 2) * Math.sin(a))}`);
  }
  return pts.join(" ");
}

/** The node drawn at the origin (0,0)-(w,h); nodeTransform places it. */
export function nodeInner(node: DesignNode): string {
  const w = Math.max(1, n(node.w)), h = Math.max(1, n(node.h));
  const gid = `g-${idOf(node.id)}`;
  const grad = node.fill2 && node.type !== "text" && node.type !== "line"
    ? `<defs><linearGradient id="${gid}" gradientTransform="rotate(${n(node.gradientAngle ?? 90)} .5 .5)"><stop offset="0" stop-color="${node.fill}"/><stop offset="1" stop-color="${node.fill2}"/></linearGradient></defs>`
    : "";
  const fill = grad ? `url(#${gid})` : paint(node.fill);
  const stroke = node.strokeWidth > 0 ? ` stroke="${paint(node.stroke)}" stroke-width="${n(node.strokeWidth)}"` : "";
  switch (node.type) {
    case "rect": return `${grad}<rect width="${w}" height="${h}" rx="${n(Math.min(node.radius, w / 2, h / 2))}" fill="${fill}"${stroke}/>`;
    case "ellipse": return `${grad}<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" fill="${fill}"${stroke}/>`;
    case "polygon": return `${grad}<polygon points="${polygonPoints(w, h, node.sides ?? 6)}" fill="${fill}"${stroke}/>`;
    case "line": return `<line x1="0" y1="${n(h / 2)}" x2="${w}" y2="${n(h / 2)}" stroke="${paint(node.stroke === "transparent" ? node.fill : node.stroke)}" stroke-width="${n(Math.max(1, node.strokeWidth))}" stroke-linecap="round"/>`;
    case "image": {
      const clip = `c-${idOf(node.id)}`;
      const r = n(Math.min(node.radius, w / 2, h / 2));
      const body = node.src ? `<image href="${escapeXml(node.src)}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"${r ? ` clip-path="url(#${clip})"` : ""}/>` : `<rect width="${w}" height="${h}" fill="none" stroke="currentColor" stroke-dasharray="6 6"/>`;
      return `${r ? `<defs><clipPath id="${clip}"><rect width="${w}" height="${h}" rx="${r}"/></clipPath></defs>` : ""}${body}${stroke ? `<rect width="${w}" height="${h}" rx="${r}" fill="none"${stroke}/>` : ""}`;
    }
    case "text": {
      const size = n(node.fontSize ?? 32), lh = n((node.lineHeight ?? 1.2) * size);
      const anchor = node.align ?? "start";
      const x = anchor === "middle" ? n(w / 2) : anchor === "end" ? w : 0;
      const lines = wrapText(node.text ?? "", w, size);
      const spans = lines.map((l, i) => `<tspan x="${x}" y="${n(size + i * lh)}">${escapeXml(l) || " "}</tspan>`).join("");
      const family = escapeXml(node.fontFamily || "Inter, system-ui, sans-serif");
      return `<text font-family="${family}" font-size="${size}" font-weight="${n(node.fontWeight ?? 400)}" text-anchor="${anchor}" fill="${paint(node.fill)}"${stroke} xml:space="preserve">${spans}</text>`;
    }
  }
  return "";
}

const ANIM_CSS: Record<Exclude<DesignAnim, "none">, string> = {
  fade: "from{opacity:0}to{opacity:1}",
  rise: "from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:none}",
  zoom: "from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}",
  spin: "from{transform:rotate(-180deg);opacity:0}to{transform:none;opacity:1}",
  pulse: "0%,100%{transform:scale(1)}50%{transform:scale(1.08)}",
};

/** The CSS of the page's animations (Motion studio); none when no node is animated. Honours reduced motion. */
export function animationCss(page: DesignPage): string {
  const used = page.nodes.filter((x) => x.anim && x.anim !== "none" && !x.hidden);
  if (!used.length) return "";
  const kinds = [...new Set(used.map((x) => x.anim as Exclude<DesignAnim, "none">))];
  const rules = used.map((x) => {
    const loop = x.anim === "pulse" ? " infinite" : " both";
    return `#a-${idOf(x.id)}{transform-box:fill-box;transform-origin:center;animation:k-${x.anim} ${n(x.animDuration ?? 0.8)}s ease-out ${n(x.animDelay ?? 0)}s${loop}}`;
  });
  return `${kinds.map((k) => `@keyframes k-${k}{${ANIM_CSS[k]}}`).join("")}${rules.join("")}@media (prefers-reduced-motion: reduce){*{animation:none!important}}`;
}

/** One node as markup: its placement group, then (when animated) an inner group the animation moves. */
export function nodeSvg(node: DesignNode): string {
  if (node.hidden) return "";
  const op = node.opacity < 1 ? ` opacity="${n(Math.max(0, node.opacity))}"` : "";
  const inner = nodeInner(node);
  const animated = node.anim && node.anim !== "none" ? `<g id="a-${idOf(node.id)}">${inner}</g>` : inner;
  return `<g transform="${nodeTransform(node)}"${op}>${animated}</g>`;
}

/** A whole page as a standalone SVG document (the export and the thumbnails). `animate`: keep the Motion CSS. */
export function pageSvg(doc: DesignDocData, index = 0, opts: { animate?: boolean; title?: string } = {}): string {
  const page = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, index))];
  const css = opts.animate ? animationCss(page) : "";
  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(doc.width)}" height="${n(doc.height)}" viewBox="0 0 ${n(doc.width)} ${n(doc.height)}" direction="ltr">${title}${css ? `<style>${css}</style>` : ""}`
    + `<rect width="100%" height="100%" fill="${paint(page.background)}"/>${page.nodes.map(nodeSvg).join("")}</svg>`;
}
