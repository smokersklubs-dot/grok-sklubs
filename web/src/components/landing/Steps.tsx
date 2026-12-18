/** « Trois étapes »: choose a companion (a working picker), give it a job, entrust and approve (a working button). */
import { useState } from "react";
import { useT } from "../../i18n";
import { CAST, ROLE, type CastKey } from "./data";
import { Companion, Heading, useToast } from "./kit";

const PICK: CastKey[] = ["mint", "sage", "juno", "lumo", "nimbus", "mochi"];
const JOBS: [string, keyof typeof ROLE][] = [["🔎", "seo"], ["💸", "sales"], ["☎️", "calls"], ["🧾", "books"], ["💬", "support"], ["📣", "social"]];

export function Steps() {
  const t = useT();
  const toast = useToast();
  const [chosen, setChosen] = useState<CastKey>("mint");
  return (
    <section className="lx-sec is-pearl2" aria-labelledby="lx-steps-t">
      <div className="lx-wrap">
        <Heading id="lx-steps-t" eyebrow={t("lx.steps.eyebrow")} title={t("lx.steps.title")} grad={t("lx.steps.grad")} />
        <ol className="lx-steps">
          <li className="lx-card lx-stp ln-reveal">
            <span className="lx-num" aria-hidden="true">01</span><h3>{t("lx.steps.s1")}</h3><p>{t("lx.steps.s1p")}</p>
            <div className="lx-pick" role="group" aria-label={t("lx.steps.s1")}>
              {PICK.map((k) => <button key={k} type="button" aria-pressed={chosen === k} aria-label={t("lx.steps.pick", { name: CAST[k].name })} className={chosen === k ? "is-on" : ""} onClick={() => setChosen(k)}><Companion id={CAST[k].id} mood={chosen === k ? "wave" : "idle"} size={56} lazy /></button>)}
            </div>
          </li>
          <li className="lx-card lx-stp ln-reveal">
            <span className="lx-num" aria-hidden="true">02</span><h3>{t("lx.steps.s2")}</h3><p>{t("lx.steps.s2p")}</p>
            <ul className="lx-jobchips">{JOBS.map(([e, r]) => <li key={r}>{e} {t(ROLE[r])}</li>)}</ul>
          </li>
          <li className="lx-card lx-stp ln-reveal">
            <span className="lx-num" aria-hidden="true">03</span><h3>{t("lx.steps.s3")}</h3><p>{t("lx.steps.s3p")}</p>
            <div className="lx-apr is-full"><b>{t("lx.app.apr")}</b><div className="lx-row"><button type="button" className="is-y" onClick={() => toast(t("lx.steps.toast"))}>{t("lx.app.approve")}</button><button type="button" className="is-n">{t("lx.app.edit")}</button></div></div>
          </li>
        </ol>
      </div>
    </section>
  );
}
