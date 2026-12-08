import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import type { Key } from "../i18n";
import { FIT, GestureRecognizer, ZOOMED, centreOn, clampView, clientToRemote, dragToWheel, fromRemote, maxZoom, realZoom, trackpadMove, zoomAt, type Gesture, type Point, type Rect, type View } from "../lib/touchView";
import { SENTINEL, diffInput, needsReset } from "../lib/phoneKeyboard";
import { preferLandscape, releaseOrientation, type FullView } from "../lib/fullView";
import type { Combo, RemoteInput, SpecialKey } from "../lib/remoteInput";
import { Icon } from "./Icon";
import "./TouchScreen.css";

/**
 * The bot's screen with a finger (and still with a mouse): zoom, pan, precise taps, scrolling, the phone's keyboard and
 * a toolbar, for watching and for driving. The picture (LiveScreen's canvas, or the screenshot) is drawn untouched inside
 * `.ts-content`, which is zoomed and moved with a CSS transform; the finger gestures (lib/touchView.ts) are read with
 * Pointer Events (https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) and turned into remote clicks, wheel
 * turns and keys (lib/remoteInput.ts).
 *
 * Driving: tap = left click where the finger is (a ring shows where it landed; a magnifier shows under a held finger),
 * long press or a two-finger tap = right click, double tap = double click, one-finger drag = mouse wheel while fitted
 * and pan while zoomed, two-finger drag = mouse wheel, pinch = zoom. « Pavé tactile »: the finger moves a pointer instead,
 * tap clicks where the pointer is. Watching: pinch and double tap zoom, drag pans.
 *
 * The browser must not scroll, zoom, bounce or go back while a finger is on the screen: `touch-action: none` and
 * `overscroll-behavior: contain` (TouchScreen.css; https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action), and
 * the touch events are cancelled (`preventDefault`, which also stops the mouse events browsers emulate after a tap,
 * https://developer.mozilla.org/en-US/docs/Web/API/Touch_events/Supporting_both_TouchEvent_and_MouseEvent) and kept away
 * from noVNC's own touch handling, whose gestures (drag = held left button, pinch = Ctrl+wheel) do not suit a phone.
 */

export type TouchCtl = ReturnType<typeof useTouchCtl>;

/** The touch layer's state, shared by the screen (TouchScreen) and its toolbar (TouchBar), which may sit elsewhere. */
export function useTouchCtl() {
  const [view, setViewRaw] = useState<View>(FIT);
  const [trackpad, setTrackpad] = useState(false);
  const [keys, setKeys] = useState(false);
  const [kbd, setKbd] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The picture's place in the box at zoom 1 and the remote size, measured by TouchScreen. */
  const geo = useRef<{ box: { w: number; h: number }; pic: Rect; rw: number; rh: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = useCallback((next: View | ((v: View) => View)) => {
    setViewRaw((v) => {
      const n = typeof next === "function" ? next(v) : next;
      const g = geo.current;
      return g ? clampView(n, g.box, g.pic, maxZoom(g.pic, g.rw)) : n;
    });
  }, []);
  const zoomed = view.z > ZOOMED;
  /** « Ajuster » when zoomed, « Taille réelle » (one remote pixel per CSS pixel, centred where the view is) otherwise. */
  const toggleZoom = useCallback(() => {
    const g = geo.current;
    if (!g || viewRef.current.z > ZOOMED) { setView(FIT); return; }
    const z = Math.max(1.5, realZoom(g.pic, g.rw));
    setView(centreOn(z, g.rw / 2, g.rh / 2, g.box, g.pic, g.rw, g.rh, maxZoom(g.pic, g.rw)));
  }, [setView]);
  const openKeyboard = useCallback(() => {
    // Focused in the tap's own handler: phones open their keyboard only for a focus that comes from the user.
    const el = field.current;
    if (!el) return;
    el.value = SENTINEL;
    el.focus({ preventScroll: true });
    el.setSelectionRange(SENTINEL.length, SENTINEL.length);
    setKbd(true);
  }, []);
  const closeKeyboard = useCallback(() => { field.current?.blur(); setKbd(false); }, []);
  return { view, setView, zoomed, toggleZoom, trackpad, setTrackpad, keys, setKeys, kbd, setKbd, openKeyboard, closeKeyboard, field, geo, viewRef };
}

const SPECIAL: { key: SpecialKey; label: string }[] = [
  { key: "Escape", label: "" }, { key: "Tab", label: "" }, { key: "ArrowLeft", label: "←" }, { key: "ArrowUp", label: "↑" }, { key: "ArrowDown", label: "↓" },
  { key: "ArrowRight", label: "→" }, { key: "Enter", label: "" }, { key: "Backspace", label: "⌫" }, { key: "Delete", label: "" }, { key: "Home", label: "" }, { key: "End", label: "" },
];
const COMBOS: { combo: Combo; label: string; name: Key }[] = [
  { combo: "ctrl+c", label: "Ctrl+C", name: "touch.copy" }, { combo: "ctrl+v", label: "Ctrl+V", name: "touch.pasteRemote" },
  { combo: "ctrl+a", label: "Ctrl+A", name: "touch.selectAll" }, { combo: "ctrl+z", label: "Ctrl+Z", name: "touch.undo" },
];
/** Keeps the phone keyboard open: a button pressed with the finger does not take the focus from the hidden field. */
const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

/** The special keys row (Échap, Tab, arrows, Entrée, Ctrl+C/V…), shown under the screen while driving. */
function KeysRow({ input }: { input: RemoteInput | null }) {
  const t = useT();
  return (
    <div className="ts-keys" role="toolbar" aria-label={t("touch.keysBar")}>
      {SPECIAL.map(({ key, label }) => (
        <button key={key} type="button" className="ts-key" disabled={!input} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => input?.key(key)} aria-label={label ? t(`touch.key.${key}` as Key) : undefined}>
          {label || t(`touch.key.${key}` as Key)}
        </button>
      ))}
      {COMBOS.map(({ combo, label, name }) => (
        <button key={combo} type="button" className="ts-key" disabled={!input} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => input?.combo(combo)} aria-label={t(name)} title={t(name)}>{label}</button>
      ))}
    </div>
  );
}

/**
 * The touch toolbar: big buttons (44 px and more) in one row at the bottom, reachable with one thumb. Driving: Clavier,
 * Touches, Ajuster / Taille réelle, Pavé tactile, Plein écran; watching: Ajuster / Taille réelle, Plein écran. Floating
 * (in full screen) it also carries « Rendre la main » (or « Prendre la main ») and the way out of full screen.
 */
export function TouchBar({ ctl, input, control, fullView, floating = false, latency, onHandBack, onTakeControl, handBackLabel }: {
  ctl: TouchCtl;
  input: RemoteInput | null;
  control: boolean;
  fullView: FullView;
  floating?: boolean;
  latency?: number | null;
  onHandBack?: () => void;
  onTakeControl?: () => void;
  handBackLabel?: string;
}) {
  const t = useT();
  const lat = latency ?? null;
  const fullLabel = t(fullView.full ? "frame.exitFullscreen" : "frame.fullscreen");
  const fullBtn = (
    <button type="button" className={`ts-btn ${fullView.full ? "is-on" : ""} ${floating ? "ts-btn-icon" : ""}`} aria-label={floating ? fullLabel : undefined} title={fullLabel} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => void fullView.toggle()}>
      <Icon name={fullView.full ? "fullscreenExit" : "fullscreen"} size={20} />{!floating && <span>{fullLabel}</span>}
    </button>
  );
  const latencyBadge = lat !== null && (
    <span className={`ts-latency ${lat < 150 ? "is-good" : lat < 400 ? "is-ok" : "is-slow"}`} role="status" title={t("touch.latency", { ms: lat })}>
      <span className="ts-latency-dot" aria-hidden="true" />{floating ? t("touch.latency", { ms: lat }) : <><span className="sr-only">{t("touch.latency", { ms: lat })}</span><span aria-hidden="true">{t("touch.latencyShort", { ms: lat })}</span></>}
    </span>
  );
  return (
    <div className={`ts-bar-wrap ${floating ? "is-floating" : ""}`}>
      {control && ctl.keys && <KeysRow input={input} />}
      <div className="ts-bar" role="toolbar" aria-label={t("touch.bar")}>
        {control && (
          // Open, it reads « Fermer le clavier » to assistive tech; on screen it stays « Clavier », lit (one line in the 52 px bar).
          <button type="button" className={`ts-btn ts-touch-only ${ctl.kbd ? "is-on" : ""}`} aria-pressed={ctl.kbd} aria-label={ctl.kbd ? t("touch.keyboardHide") : undefined} title={ctl.kbd ? t("touch.keyboardHide") : undefined} disabled={!input} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => (ctl.kbd ? ctl.closeKeyboard() : ctl.openKeyboard())}>
            <Icon name="keyboard" size={20} /><span>{t("touch.keyboard")}</span>
          </button>
        )}
        {control && (
          <button type="button" className={`ts-btn ${ctl.keys ? "is-on" : ""}`} aria-pressed={ctl.keys} disabled={!input} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => ctl.setKeys((v) => !v)}>
            <Icon name="key" size={20} /><span>{t("touch.keys")}</span>
          </button>
        )}
        <button type="button" className="ts-btn" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={ctl.toggleZoom}>
          <Icon name={ctl.zoomed ? "zoomOut" : "zoomIn"} size={20} /><span>{t(ctl.zoomed ? "touch.fit" : "touch.real")}</span>
        </button>
        {control && (
          <button type="button" className={`ts-btn ts-touch-only ${ctl.trackpad ? "is-on" : ""}`} aria-pressed={ctl.trackpad} disabled={!input} title={t("touch.trackpadHint")} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => ctl.setTrackpad((v) => !v)}>
            <Icon name="trackpad" size={20} /><span>{t("touch.trackpad")}</span>
          </button>
        )}
        {!floating && fullBtn}
        {!floating && latencyBadge}
      </div>
      {floating && (
        <div className="ts-bar-top">
          {fullBtn}
          {latencyBadge}
          {control && onHandBack && (
            <button type="button" className="ts-btn ts-btn-main" onClick={onHandBack}><Icon name="hand" size={20} /><span>{handBackLabel}</span></button>
          )}
          {!control && onTakeControl && (
            <button type="button" className="ts-btn ts-btn-main" onClick={onTakeControl}><Icon name="cursor" size={20} /><span>{t("viewer.take")}</span></button>
          )}
        </div>
      )}
    </div>
  );
}

type Ring = { id: number; x: number; y: number; right: boolean };
let ringSeq = 0;

/**
 * Where the picture sits in the box before the zoom (offsets ignore CSS transforms; the size is noVNC's own style size,
 * which offsetWidth would round).
 */
function untransformed(el: HTMLElement, root: HTMLElement): Rect {
  let x = 0, y = 0;
  let e: HTMLElement | null = el;
  while (e && e !== root) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; }
  const cs = getComputedStyle(el);
  return { x, y, w: parseFloat(cs.width) || el.offsetWidth, h: parseFloat(cs.height) || el.offsetHeight };
}

/** The picture element and its remote size: noVNC's canvas, or the screenshot. */
function surfaceOf(root: HTMLElement): { el: HTMLCanvasElement | HTMLImageElement; w: number; h: number } | null {
  const el = root.querySelector<HTMLCanvasElement | HTMLImageElement>("canvas, img");
  if (!el) return null;
  const w = el instanceof HTMLCanvasElement ? el.width : el.naturalWidth, h = el instanceof HTMLCanvasElement ? el.height : el.naturalHeight;
  return w > 0 && h > 0 ? { el, w, h } : null;
}

export function TouchScreen({ ctl, input, control, fullView, kbInset, name, latency, onHandBack, onTakeControl, handBackLabel, onBoxSize, phoneFit = false, notice = null, children }: {
  ctl: TouchCtl;
  input: RemoteInput | null;
  control: boolean;
  fullView: FullView;
  /** The height the phone keyboard covers (lib/fullView.ts useKeyboardInset): the full-screen view keeps clear of it. */
  kbInset: number;
  name: string;
  latency?: number | null;
  onHandBack: () => void;
  onTakeControl: () => void;
  handBackLabel: string;
  /** The screen box's size in CSS pixels, each time it changes (rotation, keyboard, full screen): lib/phoneFit.ts. */
  onBoxSize?: (width: number, height: number) => void;
  /** The remote screen follows the phone's size (lib/phoneFit.ts): no turning to landscape when entering full screen. */
  phoneFit?: boolean;
  /** A message with buttons over the screen (an older computer to restart…), shown in and out of full screen. */
  notice?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const vp = useRef<HTMLDivElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const rec = useRef(new GestureRecognizer());
  const [marker, setMarker] = useState<Point | null>(null);
  const [loupeAt, setLoupeAt] = useState<{ x: number; y: number; r: Point } | null>(null);
  const [rings, setRings] = useState<Ring[]>([]);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [barShown, setBarShown] = useState(true);
  const [rotateHint, setRotateHint] = useState(false);
  const live = useRef({ control, input, trackpad: ctl.trackpad, cursor });
  live.current = { control, input, trackpad: ctl.trackpad, cursor };
  const lastClick = useRef<Point | null>(null);
  const timers = useRef<Set<number>>(new Set());
  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.current.delete(id); fn(); }, ms);
    timers.current.add(id);
    return id;
  }, []);
  useEffect(() => () => { for (const id of timers.current) window.clearTimeout(id); timers.current.clear(); }, []);

  /** Measures the box and the picture at zoom 1 (from its on-screen rectangle and the current view). */
  const [pic, setPic] = useState<Rect | null>(null);
  const measure = useCallback(() => {
    const box = vp.current, s = box ? surfaceOf(box) : null;
    if (!box || !s) { ctl.geo.current = null; return null; }
    const b = box.getBoundingClientRect(), r = s.el.getBoundingClientRect();
    const p = untransformed(s.el, box);
    ctl.geo.current = { box: { w: b.width, h: b.height }, pic: p, rw: s.w, rh: s.h };
    setPic((old) => (old && Math.abs(old.x - p.x) < 0.25 && Math.abs(old.y - p.y) < 0.25 && Math.abs(old.w - p.w) < 0.25 && Math.abs(old.h - p.h) < 0.25 ? old : p));
    return { b, r, s };
  }, [ctl.geo]);

  const boxSize = useRef(onBoxSize);
  boxSize.current = onBoxSize;
  // The box changes (rotation, keyboard, full screen, a new remote size): measure again and keep the view valid.
  useLayoutEffect(() => {
    const box = vp.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      if (measure()) ctl.setView((v) => v);
      const r = box.getBoundingClientRect();
      boxSize.current?.(r.width, r.height);
    });
    ro.observe(box);
    const mo = new MutationObserver(() => { measure(); });
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["width", "height", "src", "style"] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [measure, ctl]);

  const phoneFitRef = useRef(phoneFit);
  phoneFitRef.current = phoneFit;
  // Full screen starts fitted; leaving it brings back the view from before.
  const before = useRef<View | null>(null);
  const wasFull = useRef(fullView.full);
  useEffect(() => {
    if (fullView.full === wasFull.current) return;
    wasFull.current = fullView.full;
    if (fullView.full) {
      before.current = ctl.viewRef.current;
      ctl.setView(FIT);
      setBarShown(true);
      const g = ctl.geo.current;
      const wide = !g || g.rw > g.rh;
      if (wide && !phoneFitRef.current && window.matchMedia?.("(pointer: coarse)").matches && window.innerHeight > window.innerWidth) {
        void preferLandscape().then((ok) => { if (!ok) { setRotateHint(true); later(() => setRotateHint(false), 5000); } });
      }
    } else {
      releaseOrientation();
      setRotateHint(false);
      const v = before.current;
      before.current = null;
      requestAnimationFrame(() => { measure(); ctl.setView(v ?? FIT); });
    }
  }, [fullView.full, ctl, measure, later]);

  // The floating toolbar hides itself after a while in full screen; a tap on the top edge brings it back.
  const barTimer = useRef<number | undefined>(undefined);
  const showBar = useCallback(() => {
    setBarShown(true);
    window.clearTimeout(barTimer.current);
    barTimer.current = window.setTimeout(() => setBarShown(false), 4000);
  }, []);
  useEffect(() => {
    if (fullView.full && !ctl.kbd && !ctl.keys) showBar();
    else setBarShown(true);
    return () => window.clearTimeout(barTimer.current);
  }, [fullView.full, ctl.kbd, ctl.keys, showBar]);

  // Trackpad mode starts with the pointer in the middle of the screen.
  useEffect(() => {
    if (!ctl.trackpad) { setCursor(null); return; }
    const g = ctl.geo.current ?? (measure(), ctl.geo.current);
    if (g) setCursor({ x: Math.round(g.rw / 2), y: Math.round(g.rh / 2) });
  }, [ctl.trackpad, ctl.geo, measure]);

  const ring = useCallback((x: number, y: number, right: boolean) => {
    const id = ++ringSeq;
    setRings((r) => [...r.slice(-3), { id, x, y, right }]);
    later(() => setRings((r) => r.filter((i) => i.id !== id)), 700);
  }, [later]);

  /** Where a remote pixel is drawn, in box coordinates (for the ring and the trackpad pointer). */
  const boxPointOf = useCallback((p: Point): Point | null => {
    const m = measure();
    if (!m) return null;
    return { x: m.r.left - m.b.left + ((p.x + 0.5) * m.r.width) / m.s.w, y: m.r.top - m.b.top + ((p.y + 0.5) * m.r.height) / m.s.h };
  }, [measure]);

  const remoteAt = useCallback((clientX: number, clientY: number): Point | null => {
    const m = measure();
    if (!m) return null;
    return clientToRemote(clientX, clientY, { x: m.r.left, y: m.r.top, w: m.r.width, h: m.r.height }, m.s.w, m.s.h);
  }, [measure]);

  const dragStart = useRef<Point | null>(null);
  const busy = useRef(false);
  const setBusy = (on: boolean) => { if (busy.current !== on) { busy.current = on; live.current.input?.busy?.(on); } };

  const onGesture = useCallback((g: Gesture) => {
    const { control: ctrl, input: inp, trackpad } = live.current;
    const box = vp.current?.getBoundingClientRect();
    if (!box) return;
    const bx = (x: number) => x - box.left, by = (y: number) => y - box.top;
    const pan = (dx: number, dy: number) => ctl.setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
    const driving = ctrl && !!inp;
    switch (g.t) {
      case "press":
        dragStart.current = { x: g.x, y: g.y };
        if (driving && !trackpad) setMarker({ x: bx(g.x), y: by(g.y) });
        return;
      case "hold": {
        if (!driving || trackpad) return;
        const r = remoteAt(g.x, g.y);
        if (r) setLoupeAt({ x: bx(g.x), y: by(g.y), r });
        return;
      }
      case "longpress": {
        setLoupeAt(null);
        setMarker(null);
        if (!driving) return;
        const r = trackpad ? live.current.cursor : remoteAt(g.x, g.y);
        if (!r) return;
        if (!inp.rightClick) { ring(bx(g.x), by(g.y), true); return; }
        inp.click(r.x, r.y, 2);
        navigator.vibrate?.(12);
        const p = boxPointOf(r);
        if (p) ring(p.x, p.y, true);
        return;
      }
      case "tap": {
        setLoupeAt(null);
        setMarker(null);
        if (!driving) {
          if (g.n === 2) {
            const geo = ctl.geo.current, r = remoteAt(g.x, g.y);
            if (ctl.viewRef.current.z > ZOOMED || !geo || !r) ctl.setView(FIT);
            else ctl.setView(centreOn(Math.min(2.5, maxZoom(geo.pic, geo.rw)), r.x, r.y, geo.box, geo.pic, geo.rw, geo.rh, maxZoom(geo.pic, geo.rw)));
          }
          return;
        }
        // The second tap of a double tap clicks exactly where the first did, so the remote sees a double click.
        const r = trackpad ? live.current.cursor : g.n === 2 && lastClick.current ? lastClick.current : remoteAt(g.x, g.y);
        if (!r) return;
        inp.click(r.x, r.y, 0);
        lastClick.current = r;
        const p = boxPointOf(r);
        if (p) ring(p.x, p.y, false);
        return;
      }
      case "drag": {
        setLoupeAt(null);
        setMarker(null);
        setBusy(true);
        if (driving && trackpad) {
          const geo = ctl.geo.current, cur = live.current.cursor;
          if (!geo || !cur) return;
          const d = trackpadMove(g.dx, g.dy, geo.rw / (geo.pic.w * ctl.viewRef.current.z));
          const next = { x: Math.round(Math.min(geo.rw - 1, Math.max(0, cur.x + d.x))), y: Math.round(Math.min(geo.rh - 1, Math.max(0, cur.y + d.y))) };
          live.current.cursor = next;
          setCursor(next);
          inp.move(next.x, next.y);
          return;
        }
        if (driving && ctl.viewRef.current.z <= ZOOMED) {
          const s = dragStart.current ?? { x: g.x, y: g.y };
          const r = remoteAt(s.x, s.y);
          if (r) { const w = dragToWheel(g.dx, g.dy); inp.wheel(r.x, r.y, w.dx, w.dy); }
          return;
        }
        pan(g.dx, g.dy);
        return;
      }
      case "pinch":
        setBusy(true);
        ctl.setView((v) => { const z = zoomAt(v, g.scale, bx(g.x), by(g.y)); return { ...z, tx: z.tx + g.dx, ty: z.ty + g.dy }; });
        return;
      case "twodrag": {
        setBusy(true);
        if (driving) {
          const r = remoteAt(g.x, g.y);
          if (r) { const w = dragToWheel(g.dx, g.dy); inp.wheel(r.x, r.y, w.dx, w.dy); }
        } else pan(g.dx, g.dy);
        return;
      }
      case "twotap": {
        if (!driving || !inp.rightClick) return;
        const r = remoteAt(g.x, g.y);
        if (!r) return;
        inp.click(r.x, r.y, 2);
        const p = boxPointOf(r);
        if (p) ring(p.x, p.y, true);
        return;
      }
      case "end":
        setLoupeAt(null);
        setMarker(null);
        setBusy(false);
        dragStart.current = null;
        return;
    }
  }, [ctl, remoteAt, boxPointOf, ring]);

  // Pointer and touch listeners, attached natively and once (a gesture survives re-renders): touch listeners must be
  // non-passive to cancel the browser's own handling (https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#passive).
  const handlers = useRef({ onGesture, remoteAt, ctl });
  handlers.current = { onGesture, remoteAt, ctl };
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const r = rec.current;
    const onGesture = (g: Gesture) => handlers.current.onGesture(g);
    const remoteAt = (x: number, y: number) => handlers.current.remoteAt(x, y);
    const ctl = { get viewRef() { return handlers.current.ctl.viewRef; }, setView: (v: (v: View) => View) => handlers.current.ctl.setView(v) };
    let tick: number | undefined;
    const emit = (out: Gesture[]) => {
      for (const g of out) onGesture(g);
      window.clearTimeout(tick);
      const due = r.nextTick();
      if (due !== null) tick = window.setTimeout(() => emit(r.tick(performance.now())), Math.max(0, due - performance.now()));
    };
    const touchOnly = (e: PointerEvent) => e.pointerType === "touch";
    const down = (e: PointerEvent) => {
      if (!touchOnly(e)) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* already gone */ } // https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture
      emit(r.down(e.pointerId, e.clientX, e.clientY, performance.now()));
    };
    const move = (e: PointerEvent) => { if (touchOnly(e)) emit(r.move(e.pointerId, e.clientX, e.clientY, performance.now())); };
    const up = (e: PointerEvent) => { if (touchOnly(e)) emit(r.up(e.pointerId, e.clientX, e.clientY, performance.now())); };
    const cancel = (e: PointerEvent) => { if (touchOnly(e)) emit(r.cancel()); };
    const block = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); };
    const menu = (e: MouseEvent) => { if (r.active()) e.preventDefault(); };
    // A mouse on a zoomed live screen: noVNC would map it without the zoom, so it is placed again here (remoteInput.ts).
    const mouse = (e: MouseEvent) => {
      const inp = live.current.input;
      if (!e.isTrusted || !inp?.raw || ctl.viewRef.current.z <= 1.001) return;
      const p = remoteAt(e.clientX, e.clientY);
      e.stopPropagation();
      e.preventDefault();
      if (p) inp.raw(e.type, p.x, p.y, e.button, e.buttons);
    };
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) { // a laptop's pinch arrives as Ctrl+wheel: zoom the picture, not the page
        e.preventDefault();
        e.stopPropagation();
        const b = el.getBoundingClientRect();
        ctl.setView((v) => zoomAt(v, Math.exp(-e.deltaY / 200), e.clientX - b.left, e.clientY - b.top));
        return;
      }
      const inp = live.current.input;
      if (!e.isTrusted || !inp?.raw || ctl.viewRef.current.z <= 1.001 || !live.current.control) return;
      const p = remoteAt(e.clientX, e.clientY);
      e.stopPropagation();
      e.preventDefault();
      if (p) inp.wheel(p.x, p.y, e.deltaX, e.deltaMode === 0 ? e.deltaY : e.deltaY * 40);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) el.addEventListener(type, block, { passive: false, capture: true });
    el.addEventListener("contextmenu", menu, true);
    for (const type of ["mousedown", "mouseup", "mousemove"] as const) el.addEventListener(type, mouse, true);
    el.addEventListener("wheel", wheel, { passive: false, capture: true });
    return () => {
      window.clearTimeout(tick);
      r.cancel();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) el.removeEventListener(type, block, true);
      el.removeEventListener("contextmenu", menu, true);
      for (const type of ["mousedown", "mouseup", "mousemove"] as const) el.removeEventListener(type, mouse, true);
      el.removeEventListener("wheel", wheel, true);
    };
  }, []);

  // The magnifier: the remote picture around the finger, enlarged, redrawn while it shows.
  useEffect(() => {
    if (!loupeAt) return;
    let raf = 0;
    const draw = () => {
      const c = loupe.current, box = vp.current, s = box ? surfaceOf(box) : null;
      if (c && s) {
        const dpr = window.devicePixelRatio || 1, size = c.clientWidth || 128;
        if (c.width !== Math.round(size * dpr)) { c.width = Math.round(size * dpr); c.height = Math.round(size * dpr); }
        const shown = s.el.getBoundingClientRect().width / s.w; // CSS px per remote px right now
        const span = size / (shown * 2.5); // remote px across the magnifier
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, c.width, c.height);
          try { ctx.drawImage(s.el, loupeAt.r.x - span / 2, loupeAt.r.y - span / 2, span, span, 0, 0, c.width, c.height); } catch { /* not drawable yet */ }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [loupeAt]);

  // The hidden field the phone keyboard types into (lib/phoneKeyboard.ts).
  const prev = useRef(SENTINEL);
  const composing = useRef(false);
  const flushField = () => {
    const el = ctl.field.current, inp = live.current.input;
    if (!el) return;
    const value = el.value;
    if (inp && control) for (const k of diffInput(prev.current, value)) { if (k.kind === "text") inp.text(k.text); else inp.key(k.key); }
    prev.current = value;
    if (needsReset(value, composing.current)) { el.value = SENTINEL; prev.current = SENTINEL; el.setSelectionRange(SENTINEL.length, SENTINEL.length); }
  };
  const onFieldKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const inp = live.current.input;
    if (!inp || e.nativeEvent.isComposing) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && /^[cvaz]$/i.test(k)) { e.preventDefault(); inp.combo(`ctrl+${k.toLowerCase()}` as Combo); return; }
    if (["Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Home", "End"].includes(k)) { e.preventDefault(); e.stopPropagation(); inp.key(k as SpecialKey); }
  };

  // The zoom is applied to the picture element itself (TouchScreen.css), never to its containers: noVNC measures its own
  // container to fit the picture, and a zoomed container would make it rescale to the zoomed size. The box transform
  // translate(tx, ty) scale(z) becomes, on an element placed at `pic` with its origin at its own corner,
  // translate(tx + (z − 1)·pic) scale(z).
  const v = ctl.view, at0 = pic ?? { x: 0, y: 0 };
  const zoomVars = { "--ts-x": `${v.tx + (v.z - 1) * at0.x}px`, "--ts-y": `${v.ty + (v.z - 1) * at0.y}px`, "--ts-z": String(v.z) } as React.CSSProperties;
  const g0 = ctl.geo.current;
  const cursorAt = cursor && control && ctl.trackpad && pic && g0 ? fromRemote(cursor, v, pic, g0.rw, g0.rh) : null;
  return (
    <div className={`ts ${fullView.full ? "is-full" : ""} ${control ? "is-control" : ""}`} style={fullView.full && kbInset ? { paddingBottom: kbInset } : undefined}
      onPointerMove={fullView.full ? (e) => { if (e.pointerType === "mouse" && e.clientY - e.currentTarget.getBoundingClientRect().top < 48) showBar(); } : undefined}>
      <div className="ts-viewport" ref={vp} data-zoom={ctl.view.z.toFixed(2)} style={zoomVars}>
        <div className="ts-content">{children}</div>
        {marker && <span className="ts-marker" style={{ left: marker.x, top: marker.y }} aria-hidden="true" />}
        {rings.map((r) => <span key={r.id} className={`ts-ring ${r.right ? "is-right" : ""}`} style={{ left: r.x, top: r.y }} aria-hidden="true">{r.right ? <span>{t(input?.rightClick === false ? "touch.noRightClick" : "touch.rightClick")}</span> : null}</span>)}
        {loupeAt && (
          <span className={`ts-loupe ${loupeAt.y < 150 ? "is-below" : ""}`} style={{ left: loupeAt.x, top: loupeAt.y }} aria-hidden="true">
            <canvas ref={loupe} />
          </span>
        )}
        {cursorAt && <span className="ts-cursor" style={{ left: cursorAt.x, top: cursorAt.y }} aria-hidden="true"><Icon name="cursor" size={22} /></span>}
      </div>
      {control && (
        <textarea
          ref={ctl.field}
          className="ts-field"
          aria-label={t("touch.field", { name })}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="enter"
          rows={1}
          defaultValue={SENTINEL}
          onFocus={() => { prev.current = ctl.field.current?.value ?? SENTINEL; ctl.setKbd(true); }}
          onBlur={() => ctl.setKbd(false)}
          onKeyDown={onFieldKey}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; flushField(); }}
          onInput={flushField}
        />
      )}
      {notice}
      {fullView.full && (
        <>
          <button type="button" className="ts-edge" aria-label={t("touch.showBar")} onClick={showBar} />
          <div className={`ts-float ${barShown ? "is-shown" : ""}`} onPointerDown={showBar}>
            <TouchBar ctl={ctl} input={input} control={control} fullView={fullView} floating latency={latency} onHandBack={onHandBack} onTakeControl={onTakeControl} handBackLabel={handBackLabel} />
          </div>
          {rotateHint && <div className="ts-rotate" role="status"><Icon name="smartphone" size={18} /> {t("touch.rotate")}</div>}
        </>
      )}
    </div>
  );
}
