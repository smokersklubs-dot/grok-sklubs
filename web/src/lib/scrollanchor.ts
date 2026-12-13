/**
 * « Charger les messages plus anciens » keeps your place (sweep report Hermes, ligne 20): the view is anchored on the
 * message you were looking at, not on a pixel distance from the bottom. Before the older rows arrive, the first message
 * visible at the top of the chat is noted with how far it sits below the top edge; once they are drawn (and for a short
 * while after, as pictures load and change height), the scroll is set so that this same message sits at the same place.
 * When that message is gone (deleted meanwhile), the old distance from the bottom is used. Our own code.
 */
/** `until`: end of the hold (0: the older rows have not arrived yet). */
export interface ScrollAnchor { seq: number | null; offset: number; fromBottom: number; until: number }
/** How long (ms) the place is held while pictures and cards above it finish drawing. */
export const ANCHOR_HOLD_MS = 1500;

interface Box { top: number; bottom: number }
interface ElLike { getBoundingClientRect(): Box; getAttribute(name: string): string | null }
interface ScrollerLike extends ElLike { scrollTop: number; scrollHeight: number; querySelectorAll(sel: string): ArrayLike<ElLike>; querySelector(sel: string): ElLike | null }

/** The first message whose bottom is below the top edge of the chat: the one being read. */
export function captureAnchor(scroller: ScrollerLike): ScrollAnchor {
  const top = scroller.getBoundingClientRect().top;
  const list = scroller.querySelectorAll("[data-seq]");
  for (let i = 0; i < list.length; i++) {
    const r = list[i].getBoundingClientRect();
    if (r.bottom > top + 1) return { seq: Number(list[i].getAttribute("data-seq")), offset: r.top - top, fromBottom: scroller.scrollHeight - scroller.scrollTop, until: 0 };
  }
  return { seq: null, offset: 0, fromBottom: scroller.scrollHeight - scroller.scrollTop, until: 0 };
}

/**
 * Puts the anchored message back where it was. `arrived`: the older rows are drawn — the hold of ANCHOR_HOLD_MS starts
 * then (before, while they load, the place is simply kept). Returns false once the hold is over (drop the anchor).
 */
export function restoreAnchor(scroller: ScrollerLike, a: ScrollAnchor, arrived: boolean, at = Date.now()): boolean {
  if (a.until && at >= a.until) return false;
  if (arrived && !a.until) a.until = at + ANCHOR_HOLD_MS;
  const el = a.seq !== null ? scroller.querySelector(`[data-seq="${a.seq}"]`) : null;
  if (el) {
    const shift = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - a.offset;
    if (Math.abs(shift) >= 1) scroller.scrollTop += shift;
  } else scroller.scrollTop = scroller.scrollHeight - a.fromBottom;
  return !a.until || at < a.until;
}
