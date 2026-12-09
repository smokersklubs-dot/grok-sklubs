/**
 * « Toute ton équipe, d'un coup d'œil »: the command scene (video with floating status chips) and four counters that
 * count up when they come on screen. The counters are example figures of a mock-up, and the section says so.
 */
import { useEffect, useRef, useState } from "react";
import { intlTag, useLocale, useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST, type CastKey } from "./data";
import { Companion, DemoTag, Heading, SceneVideo, useInView } from "./kit";

const STATS: [CastKey, number, Key][] = [["mint", 1284, "lx.cmd.s1"], ["lumo", 37, "lx.cmd.s2"], ["juno", 212, "lx.cmd.s3"], ["sage", 21, "lx.cmd.s4"]];

function Count({ to }: { to: number }) {
  const loc = useLocale();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduced) { setV(to); return; }
    const t0 = performance.now();
    let id = 0;
    const f = (now: number) => { const u = Math.min(1, (now - t0) / 1400); setV(Math.round(to * (1 - Math.pow(1 - u, 3)))); if (u < 1) id = requestAnimationFrame(f); };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [seen, reduced, to]);
  return <b ref={ref}>{v.toLocaleString(intlTag(loc))}</b>;
}

export function Command() {
  const t = useT();
  return (
    <section id="commandement" className="lx-sec" aria-labelledby="lx-cmd-t">
      <div className="lx-wrap">
        <Heading id="lx-cmd-t" eyebrow={t("lx.cmd.eyebrow")} title={t("lx.cmd.title")} grad={t("lx.cmd.grad")} lead={t("lx.cmd.lead")} />
        <div className="lx-cmdg">
          <div className="lx-cmd ln-reveal">
            <SceneVideo name="commande" label={t("lx.cmd.video")} />
            <span className="lx-chipf is-s1" aria-hidden="true">{t("lx.cmd.c1")}</span>
            <span className="lx-chipf is-s2 is-gold" aria-hidden="true">{t("lx.cmd.c2")}</span>
            <span className="lx-chipf is-s3" aria-hidden="true">{t("lx.cmd.c3")}</span>
          </div>
          <div className="lx-stats">
            {STATS.map(([c, n, k]) => <div key={k} className="lx-card lx-st ln-reveal"><Companion id={CAST[c].id} size={56} lazy /><Count to={n} /><span>{t(k)}</span></div>)}
          </div>
        </div>
        <p className="lx-fine is-center"><DemoTag label={t("lp.example")} /> {t("lx.cmd.note")}</p>
      </div>
    </section>
  );
}
