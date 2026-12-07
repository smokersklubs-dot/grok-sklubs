import { useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";

/**
 * The phone timeline: the playhead stays in the middle of the tracks and the film scrolls under it, as in the usual
 * phone video apps. The tracks are framed by two empty spaces half as wide as the visible tracks (StudioTimeline.tsx), so
 * the scroll position IS the time: scrollLeft / trackPx × total. Dragging the tracks moves the playhead; the playhead
 * moving (playing, a cut button) scrolls the tracks. Positions set from here are recognised, so they never loop back.
 */
export function usePhoneScroll(scroller: RefObject<HTMLDivElement | null>, active: boolean, time: number, total: number, trackPx: number, onSeek: (t: number) => void) {
  const expected = useRef(-1);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !active || !total) return;
    const x = Math.min(time, total) / total * trackPx;
    if (Math.abs(el.scrollLeft - x) <= 1) return;
    expected.current = x;
    el.scrollLeft = x;
  }, [active, time, total, trackPx]);
  return (event: UIEvent<HTMLDivElement>) => {
    if (!active || !total) return;
    const x = event.currentTarget.scrollLeft;
    if (expected.current >= 0 && Math.abs(x - expected.current) <= 1.5) return;
    expected.current = -1;
    onSeek(Math.max(0, Math.min(total, x / Math.max(1, trackPx) * total)));
  };
}
