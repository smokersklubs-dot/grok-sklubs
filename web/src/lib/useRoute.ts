import { useEffect } from "react";
import { useStore } from "../store";
import { NOTHING_OPEN, viewFromSearch, workFromSearch, type View } from "./destinations";
import { INITIAL_WORK_PATH, openWorkPath, useWorkRoute } from "./workRoute";
import { nativeSearchFor, nativeForHistorical, routeWriteQueue } from "./legacyDestinationBridge";
import { nativeViewFromAddress } from "./nativeDestinations";

/** The FIN03 studios that have no historical slug: their address is `?view=<their native name>`. */
const STUDIO_VIEWS = new Set(["design", "developer"]);

/**
 * Durable addresses for the destinations (docs/experience/MISE-EN-OEUVRE.md, « Adresses »): the screen shown is in the
 * address (`?view=<slug>`, a conversation with `&bot=<id>`, a mission with `&mission=<id>`, a création with
 * `&creation=<id>&version=<id>`), the browser's Back and Forward move between screens, a reload or a shared link opens
 * the same screen, and the older addresses (`?view=today`, `?view=chat`…) are rewritten to the current names. The
 * resolver's paths (`/missions/<id>`, `/creations/<id>/versions/<vid>`, `/decisions/<id>`, `/conversations/…`) open
 * their screen and become the app's address (lib/workRoute.ts).
 *
 * The address is read once when this module loads — before the store's start-up tidies `?bot=` and `?view=` away
 * (store.ts init) — so the screen asked for is not lost.
 */
const INITIAL = typeof window === "undefined" ? null : { view: viewFromSearch(window.location.search), work: workFromSearch(window.location.search), studio: nativeViewFromAddress(new URLSearchParams(window.location.search).get("view")) };

/** The screens with something open inside them (a mission, a création, an agent, an app, a source). */
const WORK_VIEWS = new Set<View>(["missions", "tasks", "creations", "docs", "agents", "apps", "knowledge"]);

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
    if (wanted && WORK_VIEWS.has(wanted)) useWorkRoute.setState(INITIAL!.work);
    if (wanted && nativeForHistorical(wanted) !== s.view && allowed(wanted) && wanted !== "chat") s.setView(nativeForHistorical(wanted));
    if (wanted === "chat" && s.view !== "chat" && s.selectedId) s.selectBot(s.selectedId);
    // A studio address (`?view=design|developer`) opens its studio on a reload or a shared link too, not only on Back.
    if (!wanted && INITIAL?.studio && STUDIO_VIEWS.has(INITIAL.studio) && INITIAL.studio !== s.view) s.setView(INITIAL.studio);
    if (INITIAL_WORK_PATH) openWorkPath(INITIAL_WORK_PATH);
    const write = (push: boolean) => {
      const st = useStore.getState();
      const next = nativeSearchFor(st.view, window.location.search, st.selectedId, useWorkRoute.getState());
      // A resolver path becomes the app's own address once its screen is open.
      const path = INITIAL_WORK_PATH ? "/" : window.location.pathname;
      if (next === window.location.search && path === window.location.pathname) return;
      const url = `${path}${next}${window.location.hash}`;
      if (push) window.history.pushState({ view: st.view }, "", url);
      else window.history.replaceState({ view: st.view }, "", url);
    };
    // 2. The canonical address now (a redirect for an older name, the default screen for none).
    write(false);
    // 3. Every later change of screen is a step of the history; another conversation replaces the address.
    let popping = false;
    const writer=routeWriteQueue(write);
    const off = useStore.subscribe((st, prev) => {
      if (popping) return;
      // Never carry a pending work detail from a different signed-in account into this one.
      if (st.user?.id !== prev.user?.id) {
        writer.clear();popping=true;try {useWorkRoute.setState({...NOTHING_OPEN,agentFocus:undefined});} finally {popping=false;}
        writer.enqueue(false);return;
      }
      if (st.view !== prev.view) writer.enqueue(true);
      else if (st.view === "chat" && st.selectedId !== prev.selectedId) writer.enqueue(false);
    });
    // Opening or closing a mission, a création or a version is a step of the history too.
    const offWork = useWorkRoute.subscribe((w, prev) => {
      if (popping || (w.mission === prev.mission && w.creation === prev.creation && w.version === prev.version && w.agent === prev.agent && w.app === prev.app && w.source === prev.source && w.agenda === prev.agenda)) return;
      writer.enqueue(true);
    });
    const onPop = () => {
      writer.clear();
      const view = viewFromSearch(window.location.search);
      const st = useStore.getState();
      if (!view) {
        // Back or Forward to a studio address (`?view=design|developer`).
        const studio = nativeViewFromAddress(new URLSearchParams(window.location.search).get("view"));
        if (studio && STUDIO_VIEWS.has(studio)) { popping = true; try { useWorkRoute.setState({...NOTHING_OPEN,agentFocus:undefined}); if(studio !== st.view)st.setView(studio); } finally { popping = false; } }
        return;
      }
      const bot = new URLSearchParams(window.location.search).get("bot");
      popping = true;
      try {
        useWorkRoute.setState({...(WORK_VIEWS.has(view) ? workFromSearch(window.location.search) : NOTHING_OPEN),agentFocus:undefined});
        if (view === "chat") st.selectBot(bot && st.bots[bot] ? bot : st.selectedId ?? "");
        else if (nativeForHistorical(view) !== st.view && allowed(view)) st.setView(nativeForHistorical(view));
      } finally { popping = false; }
    };
    window.addEventListener("popstate", onPop);
    return () => { writer.dispose(); off(); offWork(); window.removeEventListener("popstate", onPop); };
  }, []);
}
