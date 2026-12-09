/**
 * Dev gallery only (`section=app&sizes=1`, lot C): the real companion avatars (BotAvatar) of the sample team at 24, 40
 * and 80 px — the small marks used everywhere, the profile's larger one apart — each with its operational state as a
 * word and an icon (StatusChip), to check them in light and dark and with reduced motion (the state stays readable
 * when the companions stop moving). SAMPLE DATA (commandFixtures.ts).
 */
import { useMemo } from "react";
import { useT, type Key } from "../i18n";
import { OPERATIONAL, operationalState } from "../lib/agentProfile";
import { useStore } from "../store";
import { BotAvatar } from "../components/Avatar";
import { StatusChip } from "../components/Capability";

export function GalleryAgentSizes() {
  const t = useT();
  const all = useStore((s) => s.bots);
  const bots = useMemo(() => Object.values(all).filter((b) => b.kind === "agent").slice(0, 4), [all]);
  const live = useStore((s) => s.live);
  return (
    <main className="main dest-page" style={{ padding: 24, gap: 16, display: "flex", flexDirection: "column" }}>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "var(--fs-h1)" }}>24 · 40 · 80 px</h1>
      {bots.map((b) => {
        const state = operationalState({ pause: b.pause, live: live[b.id] });
        const op = OPERATIONAL[state];
        return (
          <section key={b.id} className="home-section" style={{ flexDirection: "row", alignItems: "center", gap: 20, flexWrap: "wrap" }} aria-label={b.name}>
            {[24, 40, 80].map((size) => <BotAvatar key={size} bot={b} size={size} />)}
            <strong>{b.name}</strong>
            <StatusChip tone={op.tone} icon={op.icon}>{t(`command.state.${state}` as Key)}</StatusChip>
          </section>
        );
      })}
    </main>
  );
}
