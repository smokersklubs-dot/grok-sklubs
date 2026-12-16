/** In-memory geometry for one Relay viewer. Points are fractions of the actual picture, never desktop input. */
export type Tool = "arrow" | "circle" | "pen" | "label";
export type Point = { x: number; y: number };
export type Mark = { tool: Tool; points: Point[]; label?: string };
export const MAX_MARKS = 32;
const MAX_POINTS = 256;
const unit = (n: number) => Math.min(1, Math.max(0, n));

export function keyboardPoint(p: Point, key: string, fine: boolean): Point {
  const d = fine ? 0.005 : 0.025;
  return { x: unit(p.x + (key === "ArrowRight" ? d : key === "ArrowLeft" ? -d : 0)),
    y: unit(p.y + (key === "ArrowDown" ? d : key === "ArrowUp" ? -d : 0)) };
}

/** Keep geometry bounded even if a pen stays down. Thin a long stroke rather than truncating its tail. */
export function extendMark(mark: Mark, next: Point): Mark {
  const { points, tool } = mark;
  if (tool === "label") return { ...mark, points: [next] };
  if (tool !== "pen") return { tool, points: [points[0], next] };
  const last = points[points.length - 1];
  if (Math.hypot(last.x - next.x, last.y - next.y) < 0.002) return mark;
  return { tool, points: [...(points.length >= MAX_POINTS ? points.filter((_, i) => i % 2 === 0) : points), next] };
}

export function finishMark(mark: Mark): Mark | null {
  const { tool, points } = mark;
  if (!points.length || points.some(p => !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1))) return null;
  if (tool === "label") {
    const label = mark.label?.trim().slice(0, 32);
    return label ? { tool, points: [points[0]], label } : null;
  }
  if (points.length < 2) return null;
  const [a, b] = points;
  if (tool !== "pen" && Math.hypot(a.x - b.x, a.y - b.y) < 0.005) return null;
  return mark;
}

export function arrowPath(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!length) return "";
  const d = Math.min(14, length * 0.45) / length;
  const x = b.x - dx * d, y = b.y - dy * d;
  return `M${a.x},${a.y}L${b.x},${b.y}M${x - dy*d/2},${y + dx*d/2}L${b.x},${b.y}L${x + dy*d/2},${y - dx*d/2}`;
}

/** Resolve only a drawing style from the caller’s words. OCR text never supplies instructions. */
export function cueFor(text: string): "circle" | "arrow" | null {
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\b(entoure[r]?|cercle|circle|encircle|rodea|circulo|einkreisen|umkreise|cerchia|circonda|circule)\b|圈出|画圈/.test(words)) return "circle";
  if (/\b(fleche|pointe|montre|arrow|point|show|flecha|senala|pfeil|zeige|freccia|indica|seta|mostre)\b|箭头|指出/.test(words)) return "arrow";
  return null;
}
