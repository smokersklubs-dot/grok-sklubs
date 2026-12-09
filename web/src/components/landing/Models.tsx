/**
 * « Tous les meilleurs modèles IA »: the twelve model cards (real third-party marks, shown to say which models a bot
 * can think with, with the ownership notice), Sage's brain switched by touching a card, and the quota demo: when a
 * subscription reaches its limit the bot moves on to the next model, same conversation (an animated example, still
 * under reduced motion).
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import type { CompanionMood } from "../character/companion";
import { CAST, MODELS, logoOf, type Model } from "./data";
import { Companion, Heading, nodes, useEvery, useLive, useTimers, useToast } from "./kit";

const PAIRS: [number, number][] = [[1, 0], [0, 2], [2, 4], [4, 7]];

function Pill({ m, dim }: { m: Model; dim?: boolean }) {
  return <span className={`lx-pillm${dim ? " is-dim" : ""}`}><img src={logoOf(m)} alt="" width={24} height={24} />{m.name}</span>;
}

export function Models() {
  const t = useT();
  const toast = useToast();
  const reduced = useReducedMotion();
  const quotaBox = useRef<HTMLDivElement>(null);
  const live = useLive(quotaBox);
  const timers = useTimers();
  const [brain, setBrain] = useState(1);
  const [mood, setMood] = useState<CompanionMood>("talk");
  const [q, setQ] = useState({ i: 0, switched: false, fill: 0 });
  const choose = (i: number) => {
    setBrain(i);
    setMood("joy");
    timers.later(() => setMood("talk"), 1800);
    toast(t("lx.mod.toast", { model: MODELS[i].name }));
  };
  const tick = (next: boolean) => {
    setQ((s) => ({ i: next ? (s.i + 1) % PAIRS.length : s.i, switched: false, fill: 0 }));
    timers.later(() => setQ((s) => ({ ...s, fill: 1 })), 60);
    timers.later(() => setQ((s) => ({ ...s, switched: true })), 2500);
  };
  const started = useRef(false);
  useEffect(() => { if (live && !started.current) { started.current = true; tick(false); } }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvery(live, 5200, () => tick(true));
  const [a, b] = PAIRS[q.i];
  const switched = reduced || q.switched;
  const sage = CAST.sage;
  return (
    <section id="modeles" className="lx-sec" aria-labelledby="lx-mod-t">
      <div className="lx-wrap">
        <Heading id="lx-mod-t" eyebrow={t("lx.mod.eyebrow")} title={t("lx.mod.title")} grad={t("lx.mod.grad")} lead={t("lx.mod.lead")} />
        <div className="lx-mods" role="group" aria-label={t("lx.mod.pick")}>
          {MODELS.map((m, i) => (
            <button key={m.name} type="button" className={`lx-card lx-mo${i === brain ? " is-on" : ""}`} aria-pressed={i === brain} onClick={() => choose(i)}>
              <img src={logoOf(m)} alt="" width={42} height={42} loading="lazy" />
              <b>{m.name}</b>
              <small>{m.maker}<br />{t(m.desc)}</small>
            </button>
          ))}
        </div>
        <div className="lx-brain">
          <div className="lx-card lx-bcard ln-reveal">
            <Companion id={sage.id} mood={mood} size={110} alt={t("lx.mod.sageAlt")} />
            <div>
              <h3>{nodes(t("lx.mod.brain", { name: sage.name }), { model: <span className="lx-g">{MODELS[brain].name}</span> })}</h3>
              <p>{t("lx.mod.hint")}</p>
              <div className="lx-bline" aria-live="polite"><Pill m={MODELS[brain]} /><span>{t("lx.mod.kept")}</span></div>
            </div>
          </div>
          <div ref={quotaBox} className="lx-card lx-bcard is-col ln-reveal">
            <h3>{t("lx.mod.qTitle")}</h3>
            <p>{t("lx.mod.qText")}</p>
            <div className="lx-bline"><Pill m={MODELS[a]} dim={switched} /><b className="lx-arr" aria-hidden="true">→</b><Pill m={MODELS[b]} dim={!switched} /></div>
            <div className="lx-quota" aria-hidden="true"><i style={{ width: reduced ? "100%" : `${q.fill * 100}%` }} className={q.fill ? "is-run" : ""} /></div>
            <p className="lx-qtxt">{switched ? t("lx.mod.qSwitch", { a: MODELS[a].name, b: MODELS[b].name }) : t("lx.mod.qWork", { model: MODELS[a].name })}</p>
          </div>
        </div>
        <p className="lx-fine is-center">{t("lx.mod.notice")}</p>
      </div>
    </section>
  );
}
