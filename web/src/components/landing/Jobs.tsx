/**
 * « Un métier pour chaque bot »: role tabs; each shows what the bot takes care of, what it waits for your approval on,
 * and a short exchange in a phone, ending on a working « Oui ». The exchange types itself in (at once under reduced
 * motion).
 */
import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import type { CompanionMood } from "../character/companion";
import { CAST, JOBS, ROLE } from "./data";
import { Companion, Heading, useTimers } from "./kit";

export function Jobs() {
  const t = useT();
  const reduced = useReducedMotion();
  const timers = useTimers();
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(0);
  const [yes, setYes] = useState(false);
  const [mood, setMood] = useState<CompanionMood>("talk");
  const job = JOBS[at];
  const c = CAST[job.who];
  const total = job.chat.length + 1;
  useEffect(() => {
    timers.clear();
    setYes(false);
    setMood("talk");
    if (reduced) { setShown(total); setMood("idle"); return; }
    setShown(0);
    for (let k = 0; k < total; k++) timers.later(() => { setShown(k + 1); if (k === total - 1) setMood("idle"); }, 400 + k * 900);
  }, [at, reduced, total, timers]);
  return (
    <section id="metiers" className="lx-sec is-pearl2" aria-labelledby="lx-jobs-t">
      <div className="lx-wrap">
        <Heading id="lx-jobs-t" eyebrow={t("lx.jobs.eyebrow")} title={t("lx.jobs.title")} grad={t("lx.jobs.grad")} lead={t("lx.jobs.lead")} />
        <div className="lx-rtabs" role="tablist" aria-label={t("lx.jobs.pick")}>
          {JOBS.map((j, i) => (
            <button key={j.who} type="button" role="tab" id={`lx-job-${i}`} aria-selected={i === at} aria-controls="lx-job" className={i === at ? "is-on" : ""} onClick={() => setAt(i)}>
              <Companion id={CAST[j.who].id} size={30} lazy />{t(ROLE[CAST[j.who].role])}
            </button>
          ))}
        </div>
        <div id="lx-job" className="lx-roles" role="tabpanel" aria-labelledby={`lx-job-${at}`}>
          <div className="lx-rinfo">
            <h3>{c.name} · {t(ROLE[c.role])}</h3>
            <p>{t(job.text)}</p>
            <div className="lx-rlist">
              <div><h4>{t("lx.jobs.does")}</h4><ul>{job.does.map((k) => <li key={k}>{t(k)}</li>)}</ul></div>
              <div><h4>{t("lx.jobs.waits")}</h4><ul>{job.waits.map((k) => <li key={k}>{t(k)}</li>)}</ul></div>
            </div>
          </div>
          <div className="lx-phone">
            <div>
              <div className="lx-ph"><Companion id={c.id} mood={yes ? "joy" : mood} size={44} /><div><b>{c.name} · {t(ROLE[c.role])}</b><small>● {t("lx.app.working")}</small></div></div>
              <div className="lx-pb">
                {job.chat.slice(0, shown).map((k) => <div key={k} className="lx-msg is-b">{t(k)}</div>)}
                {shown > job.chat.length && (
                  <div className="lx-apr">
                    <b>{t(job.ask)}</b>
                    {yes ? <p className="lx-ok">{t("lx.jobs.go")}</p> : (
                      <div className="lx-row"><button type="button" className="is-y" onClick={() => setYes(true)}>{t("lx.jobs.yes")}</button><button type="button" className="is-n">{t("lx.jobs.later")}</button></div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
