import type { KeyboardEvent, PointerEvent } from "react";

/**
 * A bar between two panels of the editor: drag it (mouse, pen or finger) or focus it and use the arrow keys to give
 * one panel more room. `value` is the size in pixels of the panel the bar resizes; `invert` when that panel is after
 * the bar (to its right, or below it).
 */
export function StudioSplitter({ orientation, value, min, max, invert = false, label, area, onChange }: {
  orientation: "vertical" | "horizontal"; value: number; min: number; max: number; invert?: boolean; label: string; area: string;
  onChange: (size: number) => void;
}) {
  const clamp = (n: number) => Math.round(Math.max(min, Math.min(max, n)));
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const el = event.currentTarget, from = orientation === "vertical" ? event.clientX : event.clientY, start = value;
    el.setPointerCapture(event.pointerId);
    el.classList.add("is-dragging");
    const move = (e: globalThis.PointerEvent) => {
      const delta = (orientation === "vertical" ? e.clientX : e.clientY) - from;
      onChange(clamp(start + (invert ? -delta : delta)));
    };
    const up = () => {
      el.classList.remove("is-dragging");
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow: Record<string, number> = orientation === "vertical" ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowDown: 1, ArrowUp: -1 };
    const d = grow[event.key];
    if (d) { event.preventDefault(); onChange(clamp(value + (invert ? -d : d) * (event.shiftKey ? 64 : 16))); }
    else if (event.key === "Home") { event.preventDefault(); onChange(min); }
    else if (event.key === "End") { event.preventDefault(); onChange(max); }
  };
  return <div className={"studio-split is-" + orientation} style={{ gridArea: area }} role="separator" tabIndex={0} aria-label={label}
    aria-orientation={orientation} aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)}
    onPointerDown={down} onKeyDown={key}><i aria-hidden="true" /></div>;
}
