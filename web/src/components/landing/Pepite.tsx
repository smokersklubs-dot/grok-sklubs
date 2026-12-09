/**
 * « Mode pépite »: Lumo scans eight clients row by row, scores each on 100, and the rare one lights the row and turns
 * the star rainbow (an illustrated example: names, signals, amounts and scores are invented, the table says so). Runs
 * once when it comes on screen and again on « Relancer l'analyse »; under reduced motion the result shows at once.
 */
import { useEffect, useRef, useState } from "react";
import { euros, useLocale, useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST } from "./data";
import { Companion, DemoTag, Heading, useInView, useTimers, useToast } from "./kit";

const ROWS: [string, Key, number, number][] = [
  ["Café Bleu", "lx.pep.r1", 42, 31], ["Studio Lune", "lx.pep.r2", 120, 48], ["Atelier Morel", "lx.pep.r3", 1840, 94], ["Maison Vert", "lx.pep.r4", 0, 12],
  ["Nova Print", "lx.pep.r5", 380, 62], ["Léa M.", "lx.pep.r6", 64, 40], ["Ô Pain", "lx.pep.r7", 210, 57], ["Kiosk 21", "lx.pep.r8", 90, 45],
];
const WIN = 2;

export function Pepite() {
  const t = useT();
  const loc = useLocale();
  const toast = useToast();
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true });
  const timers = useTimers();
  const [scored, setScored] = useState(-1);
  const [scan, setScan] = useState(-1);
  const [won, setWon] = useState(false);
  const run = () => {
    timers.clear();
    setWon(false);
    if (reduced) { setScored(ROWS.length - 1); setScan(-1); setWon(true); return; }
    setScored(-1);
    let at = 300;
    ROWS.forEach((_, i) => {
      at += i === 3 ? 1800 : 550;
      timers.later(() => { setScan(i); setScored(i); }, at);
      if (i === WIN) timers.later(() => { setWon(true); toast(t("lx.pep.toast")); }, at + 350);
    });
    timers.later(() => setScan(-1), at + 500);
  };
  useEffect(() => { if (seen) run(); }, [seen]); // eslint-disable-line react-hooks/exhaustive-deps
  const score = won ? 94 : scored >= 0 ? ROWS[scored][3] : null;
  return (
    <section className="lx-sec is-pep" aria-labelledby="lx-pep-t">
      <div className="lx-wrap">
        <Heading id="lx-pep-t" eyebrow={t("lx.pep.eyebrow")} title={t("lx.pep.title")} grad={t("lx.pep.grad")} lead={t("lx.pep.lead")} />
        <div className="lx-pep">
          <div className="lx-card lx-tbl ln-reveal">
            <table>
              <caption className="sr-only">{t("lx.pep.caption")}</caption>
              <thead><tr className="lx-tr is-h"><th>{t("lx.pep.hClient")}</th><th>{t("lx.pep.hSignal")}</th><th>{t("lx.pep.hCart")}</th><th>{t("lx.pep.hScore")}</th></tr></thead>
              <tbody>
                {ROWS.map(([name, sig, eur, sc], i) => (
                  <tr key={name} className={`lx-tr${scan === i && !(won && i === WIN) ? " is-scan" : ""}${won && i === WIN ? " is-win" : ""}`}>
                    <td>{name}</td><td>{t(sig)}</td><td>{euros(eur, loc, 0)}</td><td className="lx-sc">{i <= scored ? sc : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="lx-tbl-foot"><button type="button" className="lx-btn" onClick={run}>{t("lx.pep.rescan")}</button><DemoTag label={t("lp.example")} /></div>
          </div>
          <div ref={box} className={`lx-card lx-pbox lx-clip ln-reveal${won ? " is-on" : ""}`}>
            <div className="lx-ring" aria-hidden="true" />
            <Companion id={CAST.lumo.id} mood={won ? "joy" : "idle"} size={200} alt={t("lx.pep.alt")} className={won ? "lx-rbw" : ""} />
            <p className="lx-score">{score ?? "–"}<small>/100</small></p>
            <p aria-live="polite">{won ? t("lx.pep.found") : t("lx.pep.scanning")}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
