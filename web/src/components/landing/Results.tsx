/**
 * « Résultats »: six jobs, each with its scene video and a before / after line. The before / after figures are an
 * illustrated example (the cards say « Exemple »), not measured statistics.
 */
import { useT, type Key } from "../../i18n";
import { DemoTag, Heading, SceneVideo, useLt } from "./kit";

const CARDS: { video: string; k: string }[] = [
  { video: "seo", k: "seo" }, { video: "appel", k: "calls" }, { video: "support", k: "mail" },
  { video: "pepite", k: "gems" }, { video: "compta", k: "books" }, { video: "reseaux", k: "social" },
];

export function Results() {
  const t = useT();
  const lt = useLt();
  return (
    <section className="lx-sec" aria-labelledby="lx-res-t">
      <div className="lx-wrap">
        <Heading id="lx-res-t" eyebrow={t("lx.res.eyebrow")} title={t("lx.res.title")} grad={t("lx.res.grad")} lead={lt("lx.res.lead")} />
        <div className="lx-res">
          {CARDS.map(({ video, k }) => (
            <article key={k} className="lx-card lx-rs ln-reveal">
              <SceneVideo name={video} label={t(`lx.res.${k}.v` as Key)} />
              <div className="lx-rs-t">
                <h3>{t(`lx.res.${k}.t` as Key)}</h3>
                <p>{t(`lx.res.${k}.p` as Key)}</p>
                <div className="lx-ba">
                  <div><small>{t("lx.res.before")}</small><b>{t(`lx.res.${k}.b` as Key)}</b></div><i className="lx-arr" aria-hidden="true">→</i>
                  <div className="is-af"><small>{lt("lx.res.after")}</small><b>{t(`lx.res.${k}.a` as Key)}</b></div>
                </div>
                <DemoTag label={t("lp.example")} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
