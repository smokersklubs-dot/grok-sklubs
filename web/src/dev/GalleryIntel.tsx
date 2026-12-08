/**
 * « Intelligence Center » in the dev gallery (section=intelligence): the central brain ready with its modes, then busy,
 * offline and not connected yet; the model grid where every cell reads « to evaluate ». `empty=1`: not connected yet only.
 */
import { IntelligenceCenter } from "../components/IntelligenceCenter";
import type { IcBrain, IcView } from "../../../server/src/intelcenter";
import { NOW, type FixtureOptions } from "./fixtures";

const CRITERIA = ["coding", "reasoning", "research", "speed", "reliability", "cost", "autonomy", "tools"] as const;
const none = Object.fromEntries(CRITERIA.map((c) => [c, null])) as IcView["models"][number]["scores"];
function view(brain: Partial<IcBrain> & Pick<IcBrain, "state">): IcView {
  return {
    brain: { version: null, model: null, modes: [], active: 0, queued: 0, checkedAt: NOW, ...brain },
    criteria: CRITERIA,
    models: [
      { id: "qwen4", name: "Qwen4", main: true, scores: { ...none } },
      { id: "claude", name: "Claude", main: false, scores: { ...none } },
      { id: "codex", name: "Codex", main: false, scores: { ...none } },
      { id: "open-source", name: null, main: false, scores: { ...none } },
    ],
    benchmarks: { published: false },
  };
}
const LIVE = { version: "0.8.1", model: "qwen4-35b-a3b", modes: ["fast", "think", "deep", "work", "code"] };

export function GalleryIntel({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  const fr = o.lang === "fr";
  const cases: [string, IcView][] = empty
    ? [[fr ? "Pas encore relié" : "Not connected yet", view({ state: "not_configured" })]]
    : [
        [fr ? "Prêt" : "Ready", view({ state: "ready", ...LIVE })],
        [fr ? "Occupé" : "Busy", view({ state: "busy", ...LIVE, active: 1, queued: 2 })],
        [fr ? "Hors ligne" : "Offline", view({ state: "offline" })],
      ];
  return (
    <main className="gallery">
      {cases.map(([title, v]) => (
        <section key={title} className="gallery-section" aria-label={title}>
          <h2 className="gallery-h">{title}</h2>
          <div className="gallery-page is-auto"><IntelligenceCenter data={v} /></div>
        </section>
      ))}
    </main>
  );
}
