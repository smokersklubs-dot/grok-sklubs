/**
 * Which characters are on screen, for all of them at once: one shared IntersectionObserver. A character scrolled out of
 * view (a long bot list, an old message, a closed panel's leftovers) gets `data-away` (an attribute React does not own,
 * so a re-render never drops it), and its CSS animations pause —
 * Chromium keeps running SVG animations that nobody can see (measured: the same main-thread cost on and off screen).
 * Its JS signs of life (glances) skip their turn too, and its Web Animations pause (onScreenChange). Back in view (64 px ahead), everything resumes where it was.
 */
const AWAY = "data-away";
let observer: IntersectionObserver | null = null;
let watched = 0;
const listeners = new Map<Element, Set<(away: boolean) => void>>();

/** Be told when `el` (watched with watchOnScreen) leaves or comes back on screen — Web Animations pause there. */
export function onScreenChange(el: Element, fn: (away: boolean) => void): () => void {
  let set = listeners.get(el);
  if (!set) listeners.set(el, (set = new Set()));
  set.add(fn);
  return () => { set.delete(fn); if (!set.size) listeners.delete(el); };
}

function shared(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      const away = !e.isIntersecting;
      if (e.target.hasAttribute(AWAY) === away) continue;
      e.target.toggleAttribute(AWAY, away);
      for (const fn of listeners.get(e.target) ?? []) fn(away);
    }
  }, { rootMargin: "64px" });
  return observer;
}

export function watchOnScreen(el: Element): () => void {
  const io = shared();
  if (!io) return () => {};
  io.observe(el);
  watched++;
  return () => {
    io.unobserve(el);
    el.removeAttribute(AWAY);
    if (--watched === 0 && observer === io) { io.disconnect(); observer = null; }
  };
}

export const isAway = (el: Element): boolean => el.hasAttribute(AWAY);
