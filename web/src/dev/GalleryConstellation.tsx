/**
 * « Constellation de l'équipe » in the dev gallery (section=constellation): the real app shell — sidebar, Commandement
 * with its « Constellation » tab open — on the demo team (constellationFixtures.ts, 120 bots; `n=` changes it).
 *   &list=1      « Voir en liste » open
 *   &landing=1   the landing page's quiet version (LandingConstellation.tsx, 60 bots)
 *   &test=1      the store on window.__galleryStore and the event hook on window.__galleryEvents (browser tests)
 *   &live=1      teammates send each other messages (as the live stream delivers them), so packets travel
 */
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { dispatchServerEvent } from "../events";
import { CommandView } from "../components/CommandView";
import { Sidebar } from "../components/Sidebar";
import LandingConstellation from "../components/LandingConstellation";
import "../styles/landing.css";
import { constellationFixture, constellationStoreState } from "./constellationFixtures";
import type { FixtureOptions } from "./fixtures";

export const galleryConstellationSize = () => Number(new URLSearchParams(location.search).get("n")) || 120;

export function GalleryConstellation({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  const q = new URLSearchParams(location.search);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try { localStorage.setItem("sklubot.command.mode", "constellation"); } catch { /* not kept */ }
    const { bots, live, sections } = constellationStoreState(constellationFixture({ ...o, empty, n: galleryConstellationSize() }));
    useStore.setState({ bots, live, sections, online: true, view: "command", selectedId: null });
    if (q.get("test") === "1") Object.assign(window, { __galleryStore: useStore, __galleryEvents: dispatchServerEvent });
    setReady(true);
  }, [o.lang, o.long, empty]); // eslint-disable-line react-hooks/exhaustive-deps
  // « live »: a teammate's message to another, every second or so, through the real event path (ConstellationView).
  useEffect(() => {
    if (!ready || q.get("live") !== "1") return;
    const { links, cards } = constellationFixture({ ...o, empty, n: galleryConstellationSize() });
    const names = new Map(cards.map((c) => [c.botId, c.name]));
    let seq = 10_000, i = 0;
    const tick = window.setInterval(() => {
      const l = links[(i++ * 7) % links.length];
      if (!l) return;
      const [from, to] = i % 2 ? [l.from, l.to] : [l.to, l.from];
      dispatchServerEvent({ type: "rows", botId: to, generation: 1, rows: [{ botId: to, generation: 1, rev: 1, createdAt: Date.now(), seq: seq++, body: { kind: "message", role: "user", text: "…", origin: { kind: "bot", id: from, name: names.get(from) ?? "" } } }] });
    }, 900);
    // A reload now and then (as after any change on the team): the hand-offs found newer send their document.
    const reload = window.setInterval(() => useStore.setState((st) => ({ usageTick: st.usageTick + 1 })), 3000);
    return () => { window.clearInterval(tick); window.clearInterval(reload); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || q.get("list") !== "1") return;
    const t = window.setInterval(() => { const b = document.querySelector<HTMLButtonElement>(".cst-list-btn"); if (b) { b.click(); window.clearInterval(t); } }, 100);
    return () => window.clearInterval(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.get("landing") === "1") return <div className="pub ln"><div className="pub-in" style={{ padding: "32px 16px" }}><LandingConstellation /></div></div>;
  return ready ? <div className="shell gallery-app"><Sidebar /><CommandView /></div> : null;
}
