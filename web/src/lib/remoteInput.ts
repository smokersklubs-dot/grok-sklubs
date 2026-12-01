/**
 * What the touch layer (TouchScreen.tsx) can do on the bot's screen, in remote pixels, whatever carries it: the live
 * stream (noVNC, `vncInput`) or the screenshot mode's HTTP calls (`ComputerViewer.tsx`).
 */
import keysymdefExport from "@novnc/novnc/lib/input/keysymdef.js";

// Published as CommonJS: depending on the bundler the table arrives wrapped once more (as for RFB in LiveScreen.tsx).
const keysymdef: typeof keysymdefExport = (keysymdefExport as unknown as { default?: typeof keysymdefExport }).default ?? keysymdefExport;

export type SpecialKey = "Escape" | "Tab" | "Enter" | "Backspace" | "Delete" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";
export type Combo = "ctrl+c" | "ctrl+v" | "ctrl+a" | "ctrl+z";

export interface RemoteInput {
  /** The element the remote picture is drawn in (canvas or img), and the remote screen's size in pixels. */
  surface(): { el: HTMLElement; w: number; h: number } | null;
  click(x: number, y: number, button: 0 | 2): void;
  /** Moves the remote mouse (trackpad mode); a no-op where the remote has no hover. */
  move(x: number, y: number): void;
  wheel(x: number, y: number, dx: number, dy: number): void;
  key(key: SpecialKey): void;
  combo(combo: Combo): void;
  text(text: string): void;
  /** A finger is dragging or pinching: the stream may lower its picture quality meanwhile. */
  busy?(on: boolean): void;
  /** Right click is possible (the screenshot mode has none). */
  rightClick: boolean;
  /** A real mouse event placed again at remote pixel (x, y) (live stream only: a mouse over a zoomed picture). */
  raw?(type: string, x: number, y: number, button: number, buttons: number): void;
}

// X11 keysyms (https://www.x.org/releases/current/doc/xproto/x11protocol.html#keysym_encoding) and the matching
// KeyboardEvent.code (https://developer.mozilla.org/en-US/docs/Web/API/UI_Events/Keyboard_event_code_values).
const KEYSYMS: Record<SpecialKey, [number, string]> = {
  Escape: [0xff1b, "Escape"], Tab: [0xff09, "Tab"], Enter: [0xff0d, "Enter"], Backspace: [0xff08, "Backspace"], Delete: [0xffff, "Delete"],
  ArrowUp: [0xff52, "ArrowUp"], ArrowDown: [0xff54, "ArrowDown"], ArrowLeft: [0xff51, "ArrowLeft"], ArrowRight: [0xff53, "ArrowRight"],
  Home: [0xff50, "Home"], End: [0xff57, "End"],
};
const XK_CONTROL_L = 0xffe3;
const COMBO_LETTER: Record<Combo, [number, string]> = { "ctrl+c": [0x63, "KeyC"], "ctrl+v": [0x76, "KeyV"], "ctrl+a": [0x61, "KeyA"], "ctrl+z": [0x7a, "KeyZ"] };

/** The parts of the noVNC client used here (noVNC 1.5 docs/API.md: sendKey, qualityLevel). */
export interface VncClient {
  sendKey(keysym: number, code: string | null, down?: boolean): void;
  qualityLevel?: number;
}

/** The keysym of a typed character (noVNC lib/input/keysymdef.js: Unicode → keysym). */
export function keysymOf(ch: string): number | null {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return null;
  if (ch === "\n" || ch === "\r") return KEYSYMS.Enter[0];
  if (ch === "\t") return KEYSYMS.Tab[0];
  const k = keysymdef.lookup(cp);
  return typeof k === "number" ? k : null;
}

/**
 * The client point to give noVNC so that it lands near remote pixel (x, y) (the fallback below). noVNC maps a mouse event
 * with the canvas's on-screen rectangle (which includes our zoom) divided by its own fit scale (which does not), so the
 * point is placed with the canvas's untransformed size (offsetWidth). Mouse events carry whole CSS pixels, so this only
 * reaches every remote pixel when one remote pixel is at least one CSS pixel in noVNC's own scale.
 */
export function vncClientPoint(canvas: { getBoundingClientRect(): DOMRect; offsetWidth: number; offsetHeight: number; width: number; height: number }, x: number, y: number) {
  const r = canvas.getBoundingClientRect();
  return { clientX: r.left + ((x + 0.5) * canvas.offsetWidth) / canvas.width, clientY: r.top + ((y + 0.5) * canvas.offsetHeight) / canvas.height };
}

const HIGH = 6, LOW = 2; // noVNC's default JPEG quality, and the one used while a finger moves (fewer bytes per frame)
const WHEEL_STEP = 50; // px of wheel per remote wheel "click" (noVNC lib/rfb.js WHEEL_STEP)

/**
 * The parts of noVNC's client that send an exact pointer message (RFC 6143 §7.5.5 PointerEvent: button mask, x, y in
 * remote pixels): the static `RFB.messages.pointerEvent(sock, x, y, mask)` and the client's socket, as noVNC 1.5's own
 * `_sendMouse` uses them (lib/rfb.js). They are not in noVNC's documented API, so each use checks they are there and
 * falls back to synthetic mouse events on the canvas otherwise; the browser tests (web/scripts/touch-screen.test.mjs)
 * check the exact pixels against a fake RFB server.
 */
type VncInternals = { constructor: { messages?: { pointerEvent?: (sock: unknown, x: number, y: number, mask: number) => void } }; _sock?: unknown; _rfbConnectionState?: string; _viewOnly?: boolean };

/** The live stream: exact pointer messages (zoom-proof: a tap at ×4 lands on its own remote pixel), keys through noVNC's API. */
export function vncInput(client: VncClient, box: HTMLElement): RemoteInput {
  const canvas = () => box.querySelector("canvas");
  const internals = client as unknown as VncInternals;
  let restore: number | undefined;
  let wheelX = 0, wheelY = 0;
  const exact = (x: number, y: number, mask: number): boolean => {
    const send = internals.constructor?.messages?.pointerEvent;
    if (typeof send !== "function" || !internals._sock) return false;
    if (internals._rfbConnectionState !== "connected" || internals._viewOnly) return true; // nothing to send, as noVNC itself
    send(internals._sock, Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), mask);
    return true;
  };
  const synthetic = (type: string, x: number, y: number, button: number, buttons: number) => {
    const c = canvas();
    if (!c) return;
    const p = vncClientPoint(c, x, y);
    // noVNC emulates setCapture with a full-window element while a button is down (lib/util/events.js); the release
    // must reach that element so it lets go, as a real mouse's would.
    const proxy = document.getElementById("noVNC_mouse_capture_elem");
    const target = type === "mouseup" && proxy && proxy.style.display !== "none" ? proxy : c;
    target.dispatchEvent(new MouseEvent(type, { ...p, button, buttons, bubbles: true, cancelable: true, view: window }));
  };
  /** A mouse event in remote pixels: `buttons` as in MouseEvent.buttons (1 left, 2 right, 4 middle). */
  const mouse = (type: string, x: number, y: number, button: number, buttons: number) => {
    // RFB masks: bit 0 left, bit 1 middle, bit 2 right.
    const mask = (buttons & 1 ? 1 : 0) | (buttons & 4 ? 2 : 0) | (buttons & 2 ? 4 : 0);
    if (!exact(x, y, mask)) synthetic(type, x, y, button, buttons);
  };
  const key = (sym: number, code: string | null) => client.sendKey(sym, code);
  return {
    rightClick: true,
    surface: () => { const c = canvas(); return c && c.width > 0 ? { el: c, w: c.width, h: c.height } : null; },
    click(x, y, button) {
      const held = button === 2 ? 2 : 1;
      mouse("mousemove", x, y, 0, 0);
      mouse("mousedown", x, y, button, held);
      mouse("mouseup", x, y, button, 0);
    },
    move: (x, y) => mouse("mousemove", x, y, 0, 0),
    raw: (type, x, y, button, buttons) => mouse(type, x, y, button, buttons),
    wheel(x, y, dx, dy) {
      // One remote wheel "click" (buttons 4/5 up and down, 6/7 sideways) per WHEEL_STEP px, as noVNC does.
      wheelX += dx; wheelY += dy;
      const steps: number[] = [];
      while (Math.abs(wheelY) >= WHEEL_STEP) { steps.push(wheelY < 0 ? 8 : 16); wheelY -= Math.sign(wheelY) * WHEEL_STEP; }
      while (Math.abs(wheelX) >= WHEEL_STEP) { steps.push(wheelX < 0 ? 32 : 64); wheelX -= Math.sign(wheelX) * WHEEL_STEP; }
      for (const bit of steps) {
        if (!exact(x, y, bit)) {
          const c = canvas();
          if (c) c.dispatchEvent(new WheelEvent("wheel", { ...vncClientPoint(c, x, y), deltaX: bit >= 32 ? (bit === 32 ? -WHEEL_STEP : WHEEL_STEP) : 0, deltaY: bit < 32 ? (bit === 8 ? -WHEEL_STEP : WHEEL_STEP) : 0, deltaMode: 0, bubbles: true, cancelable: true }));
          continue;
        }
        exact(x, y, 0);
      }
    },
    key: (k) => key(...KEYSYMS[k]),
    combo(combo) {
      const [sym, code] = COMBO_LETTER[combo];
      client.sendKey(XK_CONTROL_L, "ControlLeft", true);
      client.sendKey(sym, code);
      client.sendKey(XK_CONTROL_L, "ControlLeft", false);
    },
    text(text) {
      for (const ch of text) { const sym = keysymOf(ch); if (sym !== null) key(sym, null); }
    },
    busy(on) {
      window.clearTimeout(restore);
      try {
        if (on) client.qualityLevel = LOW;
        else restore = window.setTimeout(() => { try { client.qualityLevel = HIGH; } catch { /* closed */ } }, 400);
      } catch { /* closed */ }
    },
  };
}

/** The screenshot mode's commands (POST /api/bots/:id/screen/input, server/src/routes.ts). */
export type ShotCommand = { type: "click"; x: number; y: number } | { type: "type"; text: string } | { type: "key"; key: string } | { type: "scroll"; x: number; y: number; dy: number };

/** The screenshot mode (a computer without a live stream): clicks, wheel turns (gathered for 120 ms), keys and text over HTTP; no right click, no hover. */
export function shotInput(send: (c: ShotCommand) => void, img: () => HTMLImageElement | null): RemoteInput {
  let acc: { x: number; y: number; dy: number } | null = null;
  let timer: number | undefined;
  return {
    rightClick: false,
    surface: () => { const el = img(); return el && el.naturalWidth > 0 ? { el, w: el.naturalWidth, h: el.naturalHeight } : null; },
    click(x, y, button) { if (button === 0) send({ type: "click", x, y }); },
    move() { /* no hover over HTTP */ },
    wheel(x, y, _dx, dy) {
      acc = { x, y, dy: (acc?.dy ?? 0) + dy };
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const w = acc;
        acc = null;
        if (w && Math.round(w.dy) !== 0) send({ type: "scroll", x: w.x, y: w.y, dy: Math.round(w.dy) });
      }, 120);
    },
    key: (key) => send({ type: "key", key }),
    combo: (combo) => send({ type: "key", key: combo }),
    text: (text) => { if (text) send({ type: "type", text }); },
  };
}
