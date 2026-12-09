import { useEffect } from "react";
import { useStore } from "../store";
import { searchFor, viewFromSearch, type View } from "./destinations";

/**
 * Durable addresses for the destinations (docs/experience/MISE-EN-OEUVRE.md, « Adresses »): the screen shown is in the
 * address (`?view=<slug>`, a conversation with `&bot=<id>`), the browser's Back and Forward move between screens, a
 * reload or a shared link opens the same screen, and the older addresses (`?view=today`, `?view=chat`, `?view=tasks`…)
 * are rewritten to the current names.
 *
 * The address is read once when this module loads — before the store's start-up tidies `?bot=` and `?view=` away
 * (store.ts init) — so the screen asked for is not lost.
 */
const INITIAL = typeof window === "undefined" ? null : { view: viewFromSearch(window.location.search) };

/** Whether a screen can be shown to this person now (Surveillance and Annonces are not everyone's). */
function allowed(view: View): boolean {
  const s = useStore.getState();
  return view !== "surveillance" || s.sentinel;
}

export function useRouteSync(): void {
  useEffect(() => {
    const s = useStore.getState();
    // 1. The screen the address asked for (once), unless the start-up already opened it.
    const wanted = INITIAL?.view;
    if (wanted && wanted !== s.view && allowed(wanted) && wanted !== "chat") s.setView(wanted);
    if (wanted === "chat" && s.view !== "chat" && s.selectedId) s.selectBot(s.selectedId);
    const write = (push: boolean) => {
      const st = useStore.getState();
      const next = searchFor(st.view, window.location.search, st.selectedId);
      if (next === window.location.search) return;
      const url = `${window.location.pathname}${next}${window.location.hash}`;
      if (push) window.history.pushState({ view: st.view }, "", url);
      else window.history.replaceState({ view: st.view }, "", url);
    };
    // 2. The canonical address now (a redirect for an older name, the default screen for none).
    write(false);
    // 3. Every later change of screen is a step of the history; another conversation replaces the address.
    let popping = false;
    const off = useStore.subscribe((st, prev) => {
      if (popping) return;
      if (st.view !== prev.view) write(true);
      else if (st.view === "chat" && st.selectedId !== prev.selectedId) write(false);
    });
    const onPop = () => {
      const view = viewFromSearch(window.location.search);
      if (!view) return;
      const st = useStore.getState();
      const bot = new URLSearchParams(window.location.search).get("bot");
      popping = true;
      try {
        if (view === "chat") st.selectBot(bot && st.bots[bot] ? bot : st.selectedId ?? "");
        else if (view !== st.view && allowed(view)) st.setView(view);
      } finally { popping = false; }
    };
    window.addEventListener("popstate", onPop);
    return () => { off(); window.removeEventListener("popstate", onPop); };
  }, []);
}
