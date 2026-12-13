/**
 * « Intelligence Center » in the dev gallery (section=intelligence): the central brain ready with its modes, then busy,
 * offline and not connected yet; the model grid where every cell reads « to evaluate ». `empty=1`: not connected yet only.
 */
import { IntelligenceCenter } from "../components/IntelligenceCenter";
import type { IcBenchGroup, IcBrain, IcMethod, IcProcedure, IcView } from "../../../server/src/intelcenter";
import { NOW, type FixtureOptions } from "./fixtures";

const CRITERIA = ["coding", "reasoning", "research", "speed", "reliability", "cost", "autonomy", "tools"] as const;
const none = Object.fromEntries(CRITERIA.map((c) => [c, null])) as IcView["models"][number]["scores"];
const OFF = { state: "offline" } as const;
function view(brain: Partial<IcBrain> & Pick<IcBrain, "state">, live = false): IcView {
  return {
    brain: { version: null, model: null, modes: [], active: 0, queued: 0, checkedAt: NOW, tokens24h: null, dailyTokens: null, memory: false, ...brain },
    criteria: CRITERIA,
    models: [
      { id: "qwen4", name: "Qwen4", main: true, scores: { ...none } },
      { id: "claude", name: "Claude", main: false, scores: { ...none } },
      { id: "codex", name: "Codex", main: false, scores: { ...none } },
      { id: "open-source", name: null, main: false, scores: { ...none } },
    ],
    bench: live ? { state: "ok", rows: BENCH } : OFF,
    procedures: live ? { state: "ok", rows: PROCS } : brain.state === "ready" || brain.state === "busy" ? { state: "not_enabled" } : OFF,
    experiences: live ? { state: "ok", rows: METHODS } : brain.state === "ready" || brain.state === "busy" ? { state: "not_enabled" } : OFF,
  };
}
const LIVE = { version: "0.9.1", model: "qwen4-35b-a3b", modes: ["fast", "think", "deep", "work", "code"], tokens24h: 184_250, dailyTokens: 2_000_000, memory: true };
const iso = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const BENCH: IcBenchGroup[] = [
  { suite: "im-b10", model: "qwen4-35b-a3b", method: "L1", level: "code", runs: 10, succeeded: 9, exactRate: 0.8, medianSeconds: 41.2, last: iso(2) },
  { suite: "im-b10", model: "qwen4-35b-a3b", method: "direct", level: "code", runs: 10, succeeded: 7, exactRate: 0.6, medianSeconds: 18.7, last: iso(2) },
  { suite: "d021-adaptive", model: "qwen4-35b-a3b", method: "adaptive", level: "deep", runs: 24, succeeded: 22, exactRate: 0.875, medianSeconds: 63.4, last: iso(26) },
];
const PROCS: IcProcedure[] = [
  { slug: "tests-first-small-fix", version: 2, stage: "code", title: "Écrire le test avant la petite correction", body: "Pour une correction de moins de 20 lignes : reproduire le défaut dans un test, corriger, relancer toute la suite.", status: "proposed", updated: iso(3) },
  { slug: "plan-then-split", version: 1, stage: "plan", title: "Découper le plan en étapes vérifiables", body: "Chaque étape du plan se termine par une vérification exécutable.", status: "active", updated: iso(50) },
  { slug: "retry-on-timeout", version: 1, stage: "work", title: "Relancer après un dépassement de délai", body: "Une seule relance, avec un délai doublé.", status: "retired", updated: iso(120) },
];
const METHODS: IcMethod[] = [
  { method: "L1", missions: 38, successRate: 0.89, meanSeconds: 47.5, meanCalls: 6.2 },
  { method: "direct", missions: 21, successRate: 0.71, meanSeconds: 19.1, meanCalls: 1.4 },
];

export function GalleryIntel({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  const fr = o.lang === "fr";
  const cases: [string, IcView][] = empty
    ? [[fr ? "Pas encore relié" : "Not connected yet", view({ state: "not_configured" })]]
    : [
        [fr ? "Prêt" : "Ready", view({ state: "ready", ...LIVE }, true)],
        [fr ? "Occupé" : "Busy", view({ state: "busy", ...LIVE, memory: false, active: 1, queued: 2 })],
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
