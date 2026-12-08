/**
 * The constellation's canvas in React: lays the team out (lib/constellation.ts, deterministic), loads the cached
 * character images, feeds the engine, follows the theme and reduced motion, and pauses while the page is hidden or the
 * canvas off screen. Shared by the app (ConstellationView.tsx) and the landing page (LandingConstellation.tsx).
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, type KeyboardEvent } from "react";
import { layoutConstellation, MASTER_R, NODE_R, type BadgeIcon, type Edge, type NodeState } from "../../lib/constellation";
import type { ModelInfo } from "../../lib/modelbrand";
import { lookKey } from "../../lib/constellationDemo";
import { colorOf } from "../../lib/colors";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { usePageVisible } from "../../lib/usePageVisible";
import type { AvatarColor, AvatarShape, Character } from "../../types";
import { ConstellationEngine, type EngineTheme } from "./engine";
import { loadSprites } from "./sprites";

export interface ConstellationBot {
  id: string; name: string; group: string; primary: boolean;
  shape: AvatarShape; color: AvatarColor; character: Character;
  state: NodeState; speaking: boolean; match: boolean; badge: BadgeIcon;
  /** The real bot's id (its photo, if it has one); absent for demo bots. */
  photoId?: string;
  /** The model it thinks with (lib/modelbrand.ts): its provider's small mark. */
  model?: ModelInfo | null;
}
export interface ConstellationHandle {
  pulse(a: string, b: string, kind?: "message" | "handoff"): void;
  /** A little phrase above a bot for a few seconds; false when it cannot show now (engine.ts say). */
  say(id: string, text: string): boolean;
  fit(): void;
  zoomBy(f: number): void;
  screenOf(id: string): { x: number; y: number; r: number } | null;
  reveal(id: string): void;
  points(): { id: string; x: number; y: number }[];
}
interface Props {
  bots: ConstellationBot[];
  edges: Edge[];
  /** Live edges (used lately): their way along the structure is softly lit. */
  liveEdges?: Set<string>;
  groups: { id: string; label: string }[];
  interactive: boolean;
  muted?: boolean;
  focus?: string | null;
  label: string;
  describedBy?: string;
  onHover?: (id: string | null) => void;
  onActivate?: (id: string, how: "mouse" | "touch") => void;
  onCamera?: () => void;
  onEmpty?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLCanvasElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

const SPRITE = 48;
const SPRITE_MASTER = 84;

function readTheme(el: HTMLElement): EngineTheme {
  const s = getComputedStyle(el);
  const v = (n: string) => s.getPropertyValue(n).trim();
  const probe = document.createElement("span");
  el.appendChild(probe);
  const rgb = (c: string, a: number) => {
    probe.style.color = c;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ["0", "0", "0"];
    return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${a})`;
  };
  const dark = document.documentElement.dataset.theme === "dark" || s.colorScheme === "dark";
  const t: EngineTheme = {
    badge: v("--surface-2"), link: rgb(v("--text-3"), dark ? 0.5 : 0.42), linkLive: rgb(v("--brand"), 0.85), dot: v("--accent"), flow: rgb(v("--accent"), dark ? 0.75 : 0.6), mint: v("--signature"), blue: v("--accent"),
    text: v("--text"), text2: v("--text-2"), surface: v("--surface"), border: v("--border-strong"), focus: v("--focus"), halo: rgb(v("--brand"), dark ? 0.1 : 0.07),
    font: v("--font") || "sans-serif", shadow: rgb("#2b2130", dark ? 0.5 : 0.16), // warm shadow (charbon with a touch of violet, tokens.css --shadow-*)
  };
  probe.remove();
  return t;
}

export const ConstellationCanvas = forwardRef<ConstellationHandle, Props>(function ConstellationCanvas(p, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ConstellationEngine | null>(null);
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  const handlers = useRef(p);
  handlers.current = p;

  // The layout depends only on who is there and their team: same team, same places.
  const layoutKey = p.bots.map((b) => `${b.id}:${b.group}:${b.primary ? 1 : 0}`).sort().join(",") + "#" + p.groups.map((g) => g.id).join(",");
  const layout = useMemo(() => layoutConstellation(p.bots.map((b) => ({ id: b.id, group: b.group, primary: b.primary })), p.groups.map((g) => g.id)), [layoutKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = canvas.current!;
    const e = new ConstellationEngine(c, {
      interactive: p.interactive, muted: p.muted,
      onHover: (id) => handlers.current.onHover?.(id),
      onActivate: (id, how) => handlers.current.onActivate?.(id, how),
      onCamera: () => handlers.current.onCamera?.(),
      onEmpty: () => handlers.current.onEmpty?.(),
    });
    engine.current = e;
    e.setTheme(readTheme(c.parentElement ?? c));
    const box = c.parentElement ?? c;
    const ro = new ResizeObserver(() => { const r = box.getBoundingClientRect(); e.resize(r.width, r.height); });
    ro.observe(box);
    const io = new IntersectionObserver((es) => { onScreen = es.some((x) => x.isIntersecting); e.setPaused(!onScreen || document.visibilityState === "hidden"); });
    let onScreen = true;
    io.observe(c);
    // Theme: the app's data-theme, or the system's when it follows it.
    const retheme = () => e.setTheme(readTheme(c.parentElement ?? c));
    const mo = new MutationObserver(retheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "lang"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", retheme);
    return () => { ro.disconnect(); io.disconnect(); mo.disconnect(); mq.removeEventListener("change", retheme); e.destroy(); engine.current = null; };
  }, [p.interactive, p.muted]);

  useEffect(() => { engine.current?.setReducedMotion(reduced); }, [reduced]);
  useEffect(() => { engine.current?.setPaused(!visible); }, [visible]);
  useEffect(() => { engine.current?.setFocus(p.focus ?? null); }, [p.focus]);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const groupLabel = new Map(p.groups.map((g) => [g.id, g.label]));
    e.setScene(
      p.bots.map((b) => {
        const at = layout.nodes.get(b.id) ?? { x: 0, y: 0, r: NODE_R };
        return { id: b.id, name: b.name, x: at.x, y: at.y, r: b.primary ? MASTER_R : NODE_R, primary: b.primary, sprite: lookKey(b, b.primary ? SPRITE_MASTER : SPRITE), fill: colorOf(b.color).bg, badge: b.badge, state: b.state, speaking: b.speaking, match: b.match,
          action: b.primary ? "users" : b.badge, model: b.model ? { brand: b.model.brand, family: b.model.family } : null };
      }),
      p.edges.map((x) => ({ id: x.id, a: x.a, b: x.b, live: !!p.liveEdges?.has(x.id) })),
      layout.groups.map((g) => ({ ...g, label: groupLabel.get(g.id) ?? "" })),
      layout.tree,
      layout.ties,
    );
  }, [p.bots, p.edges, p.liveEdges, p.groups, layout]);

  // The characters' images, drawn once per look, a batch at a time.
  const spriteKey = p.bots.map((b) => lookKey(b, b.primary ? SPRITE_MASTER : SPRITE)).sort().join(",");
  useEffect(() => {
    const signal = { stop: false };
    void loadSprites(p.bots.map((b) => ({ key: lookKey(b, b.primary ? SPRITE_MASTER : SPRITE), size: b.primary ? SPRITE_MASTER : SPRITE, bot: { id: b.photoId, shape: b.shape, color: b.color, name: b.name, character: b.character } })), () => engine.current?.invalidate(), signal);
    return () => { signal.stop = true; };
  }, [spriteKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    pulse: (a, b, kind) => engine.current?.pulse(a, b, kind),
    say: (id, text) => engine.current?.say(id, text) ?? false,
    fit: () => engine.current?.fit(),
    zoomBy: (f) => engine.current?.zoomBy(f),
    screenOf: (id) => engine.current?.screenOf(id) ?? null,
    reveal: (id) => engine.current?.reveal(id),
    points: () => [...layout.nodes].map(([id, n]) => ({ id, x: n.x, y: n.y })).filter((n) => p.bots.some((b) => b.id === n.id && b.match)),
  }), [layout, p.bots]);

  return (
    <canvas
      ref={canvas}
      className={`cst-canvas ${p.interactive ? "is-interactive" : ""}`}
      tabIndex={p.interactive ? 0 : -1}
      role={p.interactive ? "application" : "img"}
      aria-label={p.label}
      aria-describedby={p.describedBy}
      onKeyDown={p.onKeyDown}
      onFocus={p.onFocus}
      onBlur={p.onBlur}
    />
  );
});
