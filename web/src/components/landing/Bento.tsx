/**
 * « Tout ce qu'on attend d'un vrai coéquipier »: the bento of what a bot does — initiative, its own computer (a scene
 * video), calls (a moving waveform and a running call timer), « montre-lui une fois » (steps lighting up), meetings,
 * bots helping each other, memory. Small illustrated examples; the timer and the steps move only while on screen.
 */
import { useRef, useState } from "react";
import { colon, useLocale, useT, type Key } from "../../i18n";
import { CAST } from "./data";
import { Companion, Heading, SceneVideo, useEvery, useLive } from "./kit";

const STEPS: Key[] = ["lx.bento.s1", "lx.bento.s2", "lx.bento.s3"];

/** `meetings`: a plan people can choose today includes them (or it has no plans); until then the card says they are coming. */
export function Bento({ meetings }: { meetings: boolean }) {
  const t = useT();
  const sep = colon(useLocale());
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref);
  const [secs, setSecs] = useState(134);
  const [step, setStep] = useState(3);
  useEvery(live, 1000, () => setSecs((s) => s + 1));
  useEvery(live, 900, () => setStep((s) => (s + 1) % (STEPS.length + 2)));
  const clock = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <section className="lx-sec" aria-labelledby="lx-bento-t">
      <div className="lx-wrap">
        <Heading id="lx-bento-t" eyebrow={t("lx.bento.eyebrow")} title={t("lx.bento.title")} grad={t("lx.bento.grad")} lead={t("lx.bento.lead")} />
        <div ref={ref} className="lx-bento">
          <article className="lx-card lx-bx ln-reveal">
            <h3>{t("lx.bento.b1")}</h3><p>{t("lx.bento.b1p")}</p>
            <div className="lx-ui">
              <div className="lx-mini"><b>{t("lx.bento.b1h")}</b><br />{t("lx.bento.b1m")}</div>
              <div className="lx-mini">{(["lx.bento.b1c1", "lx.bento.b1c2", "lx.bento.b1c3"] as Key[]).map((k) => <div key={k} className="lx-chk"><i aria-hidden="true">✓</i>{t(k)}</div>)}</div>
            </div>
          </article>
          <article className="lx-card lx-bx is-w2 ln-reveal">
            <h3>{t("lx.bento.b2")}</h3><p>{t("lx.bento.b2p")}</p>
            <div className="lx-ui"><SceneVideo name="ordinateur" label={t("lx.bento.b2v")} className="lx-wide" /></div>
          </article>
          <article className="lx-card lx-bx is-w2 ln-reveal">
            <h3>{t("lx.bento.b3")}</h3><p>{t("lx.bento.b3p")}</p>
            <div className="lx-ui">
              <div className="lx-call">
                <Companion id={CAST.mint.id} mood="talk" size={84} />
                <div><b>{t("lx.bento.b3c")}</b><small>{clock}</small> · <small>{t("lx.bento.b3s")}</small>
                  <div className="lx-wave" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ animationDelay: `${(-i * 0.09).toFixed(2)}s` }} />)}</div>
                </div>
                <span className="lx-hang" aria-hidden="true">✆</span>
              </div>
              <div className="lx-mini">{t("lx.bento.b3m")}</div>
            </div>
          </article>
          <article className="lx-card lx-bx ln-reveal">
            <h3>{t("lx.bento.b4")}</h3><p>{t("lx.bento.b4p")}</p>
            <div className="lx-ui">
              <span className="lx-rec"><i />{t("lx.bento.rec")}</span>
              <ol className="lx-steps3">{STEPS.map((k, i) => <li key={k} className={i < step ? "is-on" : ""}><b>{i + 1}</b>{t(k)}</li>)}</ol>
            </div>
          </article>
          <article className="lx-card lx-bx ln-reveal">
            <h3>{t(meetings ? "lx.bento.b5" : "lx.bento.b5s")}</h3><p>{t(meetings ? "lx.bento.b5p" : "lx.bento.b5sp")}</p>
            <div className="lx-ui">
              <div className="lx-mtg" aria-hidden="true"><div>{t("lx.bento.you")}</div><div>Léa</div><div><Companion id={CAST.nimbus.id} mood="talk" size={64} lazy /></div><div>Marc</div><div>Inès</div><div>Paul</div></div>
              <div className="lx-mini">{t("lx.bento.b5m")}</div>
            </div>
          </article>
          <article className="lx-card lx-bx ln-reveal">
            <h3>{t("lx.bento.b6")}</h3><p>{t("lx.bento.b6p")}</p>
            <div className="lx-ui"><div className="lx-mini"><b>Juno</b>{sep}{t("lx.bento.b6m1")}</div><div className="lx-mini"><b>Bento</b>{sep}{t("lx.bento.b6m2")}</div></div>
          </article>
          <article className="lx-card lx-bx ln-reveal">
            <h3>{t("lx.bento.b7")}</h3><p>{t("lx.bento.b7p")}</p>
            <div className="lx-ui"><div className="lx-mini">🧠 <b>{t("lx.bento.kept")}</b>{sep}{t("lx.app.m1")}</div><div className="lx-mini is-row">{t("lx.bento.b7q")}<b className="lx-yes">{t("lx.bento.yes")}</b></div></div>
          </article>
        </div>
      </div>
    </section>
  );
}
