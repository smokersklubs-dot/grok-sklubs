/** Development-only playground of an animated companion (?dev=companion): touch it, click it, let it get bored. */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Character } from "../components/Character";
import { CHARACTER_STATES, type CharacterState } from "../lib/characterState";
import { ANIMATED_COMPANIONS } from "../components/character/companion";

function CompanionPlayground() {
  const ids = Object.keys(ANIMATED_COMPANIONS);
  const [id, setId] = useState(ids[0]);
  const [state, setState] = useState<CharacterState>("idle");
  const bot = { name: "Compagnon", shape: "pebble" as const, color: "indigo" as const, character: { type: "companion" as const, companion: id } };
  return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", gap: 24, padding: 24, background: "var(--bg)", color: "var(--text)" }}>
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
      <select className="input" value={id} onChange={(e) => setId(e.target.value)}>{ids.map((x) => <option key={x}>{x}</option>)}</select>
      <select className="input" value={state} onChange={(e) => setState(e.target.value as CharacterState)}>{CHARACTER_STATES.map((s) => <option key={s}>{s}</option>)}</select>
    </div>
    <Character bot={bot} size={220} state={state} interactive />
    <div style={{ display: "flex", gap: 16 }}>{[40, 72].map((s) => <Character key={s} bot={bot} size={s} state={state} interactive />)}</div>
  </main>;
}

export function mountCompanionPlayground(root: HTMLElement) {
  createRoot(root).render(<CompanionPlayground />);
}
