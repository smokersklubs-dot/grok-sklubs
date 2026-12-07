/**
 * « Relier cet ordinateur… » asked by the desktop app (menu, tray, sklubot://relier: lib/desktopRelay.ts) for the
 * « Mes appareils reliés » page, which may not be on screen yet: kept until its button takes it (RelayLink.tsx).
 */
let pending = false;
const listeners = new Set<() => void>();

export function requestLinkHere(): void {
  pending = true;
  for (const f of listeners) f();
}

/** True once per request. */
export function takeLinkHere(): boolean {
  const p = pending;
  pending = false;
  return p;
}

export function onLinkHere(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
