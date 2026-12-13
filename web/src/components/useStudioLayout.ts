import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

export type RoomMode = "phone" | "medium" | "wide";
export interface RoomSizes { bin: number; inspector: number; timeline: number }
const DEFAULT: RoomSizes = { bin: 260, inspector: 380, timeline: 330 };
const KEY = "studio.room";
function read(): RoomSizes {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && [v.bin, v.inspector, v.timeline].every(n => Number.isFinite(n) && n > 0 && n < 4000)) return { bin: v.bin, inspector: v.inspector, timeline: v.timeline };
  } catch { /* private mode or an old value */ }
  return DEFAULT;
}

/**
 * The editing room's layout follows the width it gets (not the window): a phone layout under 720 px, viewer and
 * inspector side by side up to 1180 px, and the full room (media bin, viewer, inspector) above. The sizes chosen with
 * the bars between panels are remembered on this device.
 */
export function useStudioLayout(root: RefObject<HTMLElement | null>) {
  const [mode, setMode] = useState<RoomMode>("medium");
  const [landscape, setLandscape] = useState(false);
  const [sizes, setSizes] = useState<RoomSizes>(read);
  const watched = useRef<{ el: Element; stop: () => void } | null>(null);
  // The editor renders its room only once the montage is loaded: start watching as soon as the element exists.
  useEffect(() => {
    const el = root.current;
    if (!el || watched.current?.el === el) return;
    watched.current?.stop();
    const short = window.matchMedia("(max-height: 599px)");
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      // The desktop inspector needs 600px of height. Use the same editing tools
      // in sheets on a short screen and keep the preview beside the tracks.
      setLandscape(short.matches && w >= 560);
      setMode(short.matches || w < 720 ? "phone" : w < 1180 ? "medium" : "wide");
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(el);
    short.addEventListener("change", measure);
    watched.current = { el, stop: () => {
      watch?.disconnect();
      short.removeEventListener("change", measure);
    } };
  });
  useEffect(() => () => {
    watched.current?.stop();
    watched.current = null;
  }, []);
  const resize = (key: keyof RoomSizes, value: number) => setSizes(s => {
    const next = { ...s, [key]: value };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const style = { "--room-bin": sizes.bin + "px", "--room-inspector": sizes.inspector + "px", "--room-timeline": sizes.timeline + "px" } as CSSProperties;
  return { mode, landscape, sizes, resize, style };
}
