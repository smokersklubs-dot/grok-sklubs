/**
 * « Fonctions » in the dev gallery (section=fonctions): the screens brought back from the « fonctions manquantes » branch
 * — the team's week of routines (RoutineWeek.tsx), the « Paiement Stripe » trigger (StripeTrigger.tsx, inside the
 * webhook's protection HookSecurity.tsx), « qui peut demander quoi à qui » (TeamAskMatrix.tsx), the ready-made
 * providers Perplexity, Qwen and MiniMax (ProviderPresets.tsx) — and main's own night shift and morning digest
 * settings they sit next to. Sample data only (featuresFixtures.ts): nothing reaches a server, Stripe or a provider.
 * view=week (default) · view=stripe · view=ask · view=night · view=providers. empty=1: nothing planned, open team.
 */
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { RoutineModeSwitch, RoutineWeek, type RoutineMode } from "../components/RoutineWeek";
import { NewStripeTrigger } from "../components/StripeTrigger";
import { HookSecurity } from "../components/HookSecurity";
import { TeamAskMatrix } from "../components/TeamAskMatrix";
import { NightShiftSection } from "../components/NightShiftSettings";
import { TodaySettingsSection } from "../components/TodayView";
import { PresetHints, PresetTiles } from "../components/ProviderPresets";
import { askMatrixFixture, askMatrixHierarchyFixture, FEATURE_BOTS, presetsFixture, routineWeekFixture } from "./featuresFixtures";
import { hookUnsignedFixture } from "./trustFixtures";
import { fakeBot, NOW, type FixtureOptions } from "./fixtures";

export function GalleryFeatures({ o, empty, view }: { o: FixtureOptions; empty: boolean; view: string }) {
  const fr = o.lang === "fr";
  const L = (a: string, b: string) => (fr ? a : b);
  const [mode, setMode] = useState<RoutineMode>("week");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const colors = ["teal", "indigo", "amber"] as const;
    const bots = Object.fromEntries(FEATURE_BOTS.map((b, i) => fakeBot(o, { id: b.id, name: b.name, sectionId: b.sectionId, color: colors[i] })).map((b) => [b.id, b]));
    useStore.setState({ bots, sections: [
      { id: "sec_sales", name: L("Ventes", "Sales"), position: 0, createdAt: NOW, paused: false },
      { id: "sec_support", name: L("Service client", "Support"), position: 1, createdAt: NOW, paused: false },
    ] } as never);
    setReady(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return null;
  const page = (label: string, title: string, body: React.ReactNode) => (
    <main className="gallery-body">
      <section className="gallery-section" aria-label={label}>
        <h2>{title}</h2>
        <div className="gallery-page is-auto app-settings-content settings-pane">{body}</div>
      </section>
    </main>
  );
  if (view === "stripe") {
    const presets = { event: "payment" as const, minAmount: 1000, currency: "eur" };
    return (
      <main className="gallery-body">
        <section className="gallery-section" aria-label="Stripe">
          <h2>{L("Réglages du bot → Routines : Quand Stripe…", "Bot settings → Routines: When Stripe…")}</h2>
          <div className="gallery-page is-auto settings-pane"><NewStripeTrigger bot={fakeBot(o, { id: "bot_max", name: "Max" })} onDone={() => undefined} /></div>
        </section>
        <section className="gallery-section" aria-label={L("Protection du webhook Stripe", "Stripe webhook protection")}>
          <h2>{L("La routine Stripe : l'étape à faire dans Stripe", "The Stripe routine: the step to do in Stripe")}</h2>
          <div className="gallery-page is-auto settings-pane"><HookSecurity routineId="rt_stripe" initial={{ ...hookUnsignedFixture(o), refusals: empty ? [] : hookUnsignedFixture(o).refusals, stripe: presets }} /></div>
        </section>
      </main>
    );
  }
  if (view === "ask") return page("ask", L("Réglages → Équipe : qui peut demander quoi à qui", "Settings → Team: who can ask what of whom"), <TeamAskMatrix initial={empty ? askMatrixFixture(true) : askMatrixHierarchyFixture()} />);
  if (view === "night") {
    return page("night", L("Réglages → Points quotidiens : mode nuit et point du matin", "Settings → Check-ins: night shift and morning digest"), <><NightShiftSection /><TodaySettingsSection /></>);
  }
  if (view === "providers") {
    const presets = presetsFixture();
    return page("providers", L("Réglages → Modèles : fournisseurs prêts à l'emploi", "Settings → Models: ready-made providers"), <>
      <PresetTiles presets={presets} taken={new Set()} onPick={() => undefined} />
      <PresetHints p={presets.perplexity} />
    </>);
  }
  return page("week", L("Réglages du bot → Routines → Semaine", "Bot settings → Routines → Week"), <>
    <RoutineModeSwitch mode={mode} onChange={setMode} />
    <RoutineWeek initial={routineWeekFixture(o, empty)} now={NOW} onOpen={() => setMode("list")} />
  </>);
}
