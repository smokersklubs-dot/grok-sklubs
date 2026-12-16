/**
 * « Sklubot au travail » on the landing page, right after the hero: a scroll-driven demo of the app (WorkDemo.tsx, its
 * own chunk, fetched when the section comes near). This part stays in the landing chunk and holds what must be there
 * from the first paint: the tall section and its sticky stage (their size never changes, so nothing shifts when the demo
 * arrives), the title, a link to skip the section, and the scenario as an ordered list for screen readers (the moving
 * window is decorative, aria-hidden). Under reduced motion the section is not tall nor sticky: the demo shows its final
 * state, still, next to the same list, visible. The scenario is simulated and says so (« Démonstration »).
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useT, type Key } from "../i18n";
import { useReducedMotion } from "../lib/useReducedMotion";
import "../styles/landingwork.css";

const WorkDemo = lazy(() => import("./WorkDemo"));
const STEPS: Key[] = ["ln.work.sr1", "ln.work.sr2", "ln.work.sr3", "ln.work.sr4", "ln.work.sr5", "ln.work.sr6"];

export function LandingWork() {
  const t = useT();
  const still = useReducedMotion();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = section.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const skip = (e: React.MouseEvent) => {
    e.preventDefault();
    const end = document.getElementById("ln-work-end");
    end?.scrollIntoView({ block: "start" });
    end?.focus({ preventScroll: true });
  };

  return (
    <section ref={section} id="work" className={`ln-work ${still ? "is-still" : ""}`} aria-labelledby="work-title">
      <a className="ln-work-skip" href="#ln-work-end" onClick={skip}>{t("ln.work.skip")}</a>
      <div ref={stage} className="ln-work-stage">
        <header className="ln-work-head">
          <p className="pub-kicker">{t("ln.work.kicker")}</p>
          <h2 id="work-title" className="pub-h2">{t("ln.work.title")}</h2>
          <p className="pub-lead">{t("ln.work.sub")}</p>
        </header>
        {near ? <Suspense fallback={<div className="ln-work-ph" />}><WorkDemo stage={stage} section={section} still={still} /></Suspense> : <div className="ln-work-ph" />}
      </div>
      <div className="ln-work-steps">
        <h3>{t("ln.work.stepsTitle")}</h3>
        <ol>{STEPS.map((k) => <li key={k}>{t(k)}</li>)}</ol>
        <p className="ln-work-note">{t("ln.work.note")}</p>
      </div>
      <span id="ln-work-end" className="ln-work-end" tabIndex={-1} />
    </section>
  );
}
