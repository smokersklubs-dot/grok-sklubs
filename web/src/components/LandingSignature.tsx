/**
 * The landing page's signature moment (Landing.tsx): « Choisis une mission, ton équipe se lève ». The visitor picks a
 * mission; the bots of the real team templates behind it (GET /api/public/landing → templates, their names, jobs and
 * looks) rise one by one onto a lit stage, the first one leads and says the plan, a click on a bot shows what it does,
 * and « Créer cette équipe » leads to sign-up. Nothing is invented: the missions only group real templates, and a
 * mission whose templates are missing on this server is not offered (with no template at all, the sample team).
 * Accessible: the missions are buttons (aria-pressed), the stage is a list with names and jobs, its change is announced
 * once (aria-live), the characters are decoration. Motion (the rise, the spotlights) stops under reduced motion.
 */
import { useMemo, useState } from "react";
import { useT, type Key } from "../i18n";
import type { LandingTemplate } from "./Landing";
import { Bot, FALLBACK, type DeskBot } from "./LandingVisuals";
import { SectionHead } from "./PublicChrome";
import "../styles/landingsignature.css";

/** Each mission groups real templates (by id); the order is the stage's order, the first bot leads. */
const MISSIONS: { id: string; label: Key; templates: string[] }[] = [
  { id: "shop", label: "ln.sig.m.shop", templates: ["boutique-en-ligne", "reseaux-sociaux", "service-client"] },
  { id: "clients", label: "ln.sig.m.clients", templates: ["prospection-b2b", "veille-recherche", "seo-contenu"] },
  { id: "days", label: "ln.sig.m.days", templates: ["assistant-personnel", "secretariat", "suivi-finances"] },
  { id: "visible", label: "ln.sig.m.visible", templates: ["seo-contenu", "reseaux-sociaux", "controle-qualite-pages"] },
];
const MAX_ON_STAGE = 4;

interface Member extends DeskBot { what: string }

function teamOf(templates: LandingTemplate[], ids: string[]): Member[] {
  const out: Member[] = [];
  for (const id of ids) {
    const tpl = templates.find((x) => x.id === id);
    for (const b of tpl?.bots ?? []) if (out.length < MAX_ON_STAGE && !out.some((m) => m.name === b.name)) out.push({ name: b.name, job: tpl!.title, look: b.look, what: b.role });
  }
  return out;
}

export function LandingSignature({ templates, onStart, canStartFree }: { canStartFree: boolean; templates: LandingTemplate[]; onStart: () => void }) {
  const t = useT();
  const missions = useMemo(() => MISSIONS.map((m) => ({ ...m, team: teamOf(templates, m.templates) })).filter((m) => m.team.length >= 2), [templates]);
  const sample: Member[] = useMemo(() => FALLBACK.map((b) => ({ name: b.name, job: t(b.job), look: b.look, what: t(b.job) })), [t]);
  const [pick, setPick] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const mission = missions[Math.min(pick, missions.length - 1)];
  const team = mission?.team ?? sample;
  const lead = team[0];
  const shown = focus !== null && team[focus] ? team[focus] : null;
  const choose = (i: number) => { setPick(i); setFocus(null); };

  return (
    <section id="signature" className="ln-section lsg" aria-labelledby="sig-title">
      <div className="pub-in">
        <SectionHead id="sig-title" kicker={t("ln.sig.kicker")} title={t("ln.sig.title")} sub={t("ln.sig.sub")} />
        {missions.length > 0 && (
          <div className="lsg-missions" role="group" aria-label={t("ln.sig.pick")}>
            {missions.map((m, i) => (
              <button key={m.id} type="button" className={`lsg-mission ${i === pick ? "is-on" : ""}`} aria-pressed={i === pick} onClick={() => choose(i)}>{t(m.label)}</button>
            ))}
          </div>
        )}
        <div className="lsg-stage" key={mission?.id ?? "sample"}>
          <div className="lsg-floor" aria-hidden="true" />
          <p className="lsg-say" aria-live="polite">
            <b>{(shown ?? lead).name}</b> {shown ? shown.what : t("ln.sig.plan")}
          </p>
          <ul className="lsg-team" style={{ "--n": team.length } as React.CSSProperties}>
            {team.map((m, i) => (
              <li key={`${m.name}-${i}`} className={`lsg-bot ${i === 0 ? "is-lead" : ""} ${focus === i ? "is-focus" : ""}`} style={{ "--i": i } as React.CSSProperties}>
                <button type="button" className="lsg-bot-btn" aria-pressed={focus === i} onClick={() => setFocus(focus === i ? null : i)}>
                  <span className="lsg-light" aria-hidden="true" />
                  <span className="lsg-face" aria-hidden="true"><Bot b={m} size={i === 0 ? 156 : 128} state={focus === i ? "speaking" : i === 0 ? "happy" : "working"} interactive /></span>
                  <span className="lsg-name">{m.name}{i === 0 && <span className="lsg-lead">{t("ln.sig.lead")}</span>}</span>
                  <span className="lsg-job">{m.job}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="lsg-cta">
            <button type="button" className="pub-btn is-primary is-lg" onClick={onStart}><span>{t("ln.sig.cta")}</span><span className="pub-btn-arrow" aria-hidden="true">→</span></button>
            {(!mission || canStartFree) && <p className="lsg-note">{t(mission ? "ln.sig.note" : "ln.sig.noteSample")}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
