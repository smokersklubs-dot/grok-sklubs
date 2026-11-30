/**
 * Which characters are on screen, for all of them at once: one shared IntersectionObserver. A character scrolled out of
 * view (a long bot list, an old message, a closed panel's leftovers) gets `data-away` (an attribute React does not own,
 * so a re-render never drops it), and its CSS animations pause —
 * Chromium keeps running SVG animations that nobody can see (measured: the same main-thread cost on and off screen).
 * Its JS signs of life (glances) skip their turn too. Back in view (64 px ahead), everything resumes where it was.
 */
const AWAY = "data-away";
let observer: IntersectionObserver | null = null;
let watched = 0;

function shared(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries) e.target.toggleAttribute(AWAY, !e.isIntersecting);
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
