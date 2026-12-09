/**
 * The landing page's « Ton équipe, en direct »: the constellation, quiet and running by itself, with a made-up team of
 * about 60 bots (lib/constellationDemo.ts) — no real data, no network. Loaded on demand (the dev gallery, GalleryConstellation.tsx) when the
 * section comes near the screen. Under reduced motion it stays still (no travelling packet, nothing moves).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { badgeOf, edgesOf, type NodeState } from "../lib/constellation";
import { demoTeam } from "../lib/constellationDemo";
import { modelInfoOf } from "../lib/modelbrand";
import { useReducedMotion } from "../lib/useReducedMotion";
import { ConstellationCanvas, type ConstellationBot, type ConstellationHandle } from "./constellation/ConstellationCanvas";
import "../styles/constellation.css";

export const DEMO_SIZE = 60;

export default function LandingConstellation({ size = DEMO_SIZE }: { size?: number }) {
  const t = useT();
  const reduced = useReducedMotion();
  // The roles only choose the badges (no text of the team is shown), so the English ones do for every language.
  const team = useMemo(() => demoTeam(size, "en"), [size]);
  const [states, setStates] = useState<Record<string, { state: NodeState; speaking: boolean }>>({});
  const map = useRef<ConstellationHandle>(null);
  const edges = useMemo(() => edgesOf(team.links, new Set(team.bots.map((b) => b.id))), [team]);
  const bots: ConstellationBot[] = useMemo(() => team.bots.map((b) => ({
    id: b.id, name: b.name, group: b.group, primary: b.primary, shape: b.shape, color: b.color, character: b.character,
    state: states[b.id]?.state ?? b.state, speaking: states[b.id]?.speaking ?? b.speaking, match: true, badge: badgeOf(b.label, b.primary), model: modelInfoOf(b.model),
  })), [team, states]);
  const live = useMemo(() => new Set(edges.filter((_, i) => i % 4 === 0).map((e) => e.id)), [edges]);

  // The show: a message along a link now and then, and a bot that starts or finishes something.
  useEffect(() => {
    if (reduced || !edges.length) return;
    const send = window.setInterval(() => {
      const e = edges[Math.floor(Math.random() * edges.length)];
      const kind = Math.random() < 0.2 ? "handoff" : "message";
      if (Math.random() < 0.5) map.current?.pulse(e.a, e.b, kind); else map.current?.pulse(e.b, e.a, kind);
    }, 1100);
    const change = window.setInterval(() => {
      const b = team.bots[1 + Math.floor(Math.random() * (team.bots.length - 1))];
      if (!b) return;
      const roll = Math.random();
      setStates((s) => ({ ...s, [b.id]: { state: roll < 0.45 ? "working" : roll < 0.55 ? "waiting" : "idle", speaking: roll < 0.2 } }));
    }, 1600);
    return () => { window.clearInterval(send); window.clearInterval(change); };
  }, [edges, team, reduced]);

  return (
    <div className="ln-cst">
      <ConstellationCanvas ref={map} bots={bots} edges={edges} liveEdges={live} groups={team.groups.map((g) => ({ id: g.id, label: "" }))} interactive={false} muted label={t("ln.cst.alt", { n: bots.length })} />
    </div>
  );
}
