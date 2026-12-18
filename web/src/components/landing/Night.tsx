/**
 * « Pendant que tu dors, ils livrent »: the dark night band — the night's timeline lighting up step by step while on
 * screen, the night scene video and the 7 am summary (an illustrated example).
 */
import { useRef, useState } from "react";
import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { DemoTag, Heading, SceneVideo, useEvery, useLive } from "./kit";

const TIMES = ["22:00", "23:30", "01:15", "03:40", "05:50", "07:00"];

export function Night() {
  const t = useT();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLOListElement>(null);
  const live = useLive(ref);
  const [lit, setLit] = useState(0);
  useEvery(live, 800, () => setLit((n) => (n + 1) % (TIMES.length + 3)));
  const on = reduced ? TIMES.length : lit;
  return (
    <section className="lx-sec lx-night" aria-labelledby="lx-night-t">
      <div className="lx-stars" aria-hidden="true" />
      <div className="lx-wrap">
        <Heading id="lx-night-t" eyebrow={t("lx.night.eyebrow")} title={t("lx.night.title")} grad={t("lx.night.grad")} lead={t("lx.night.lead")} />
        <div className="lx-ng">
          <ol ref={ref} className="lx-tl">
            {TIMES.map((time, i) => (
              <li key={time} className={i < on ? "is-on" : ""}><small>{time}</small><b>{t(`lx.night.t${i + 1}` as Key)}</b><span>{t(`lx.night.d${i + 1}` as Key)}</span></li>
            ))}
          </ol>
          <div>
            <SceneVideo name="nuit" label={t("lx.night.video")} className="lx-night-v" />
            <div className="lx-brief">
              <b>{t("lx.night.brief")}</b><DemoTag label={t("lp.example")} />
              <ul>{[1, 2, 3, 4].map((i) => <li key={i}>{t(`lx.night.b${i}` as Key)}</li>)}</ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
