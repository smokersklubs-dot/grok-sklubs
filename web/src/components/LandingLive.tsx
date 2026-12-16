import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { SectionHead } from "./PublicChrome";

/** « Ton équipe, en direct » on the landing page: the constellation's code loads only when the section comes near. */
const LandingConstellation = lazy(() => import("./LandingConstellation"));

export function LandingLive() {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section id="live" className="ln-section" aria-labelledby="live-title">
      <div className="pub-in">
        <SectionHead id="live-title" kicker={t("ln.cst.kicker")} title={t("ln.cst.title")} sub={t("ln.cst.sub")} />
        <div ref={box} className="ln-cst-slot">
          {near ? <Suspense fallback={<div className="ln-cst" />}><LandingConstellation /></Suspense> : <div className="ln-cst" />}
        </div>
        <p className="ln-cst-note">{t("ln.cst.note")}</p>
      </div>
    </section>
  );
}
