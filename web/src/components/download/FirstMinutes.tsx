/**
 * « Tes 5 premières minutes »: what opening the app looks like — pick a companion (a working picker), connect tools
 * (an illustrated example: the buttons only show what happens), give a first mission.
 */
import { useState } from "react";
import { useT } from "../../i18n";
import { CAST, type CastKey } from "../landing/data";
import { Companion, DemoTag, Heading, useToast } from "../landing/kit";

const PICK: CastKey[] = ["mint", "sage", "juno", "lumo", "nimbus", "mochi", "nox", "tao"];
/** Apps that really connect in one click (server/src/catalog.ts, oauthClient "dynamic"): no key, no developer console. */
const TOOLS = ["Notion", "Linear", "Klaviyo", "Composio Connect"];

export function FirstMinutes() {
  const t = useT();
  const toast = useToast();
  const [chosen, setChosen] = useState<CastKey>("mint");
  const [linked, setLinked] = useState<string[]>([]);
  return (
    <section className="lx-sec is-pearl2" aria-labelledby="dl-first-t">
      <div className="lx-wrap">
        <Heading id="dl-first-t" eyebrow={t("dlx.first.eyebrow")} title={t("dlx.first.title")} grad={t("dlx.first.grad")} lead={t("dlx.first.lead")} />
        <ol className="dlx-first">
          <li className="lx-card dlx-fm ln-reveal">
            <h3>{t("dlx.first.c1")}</h3><p>{t("dlx.first.c1p")}</p>
            <div className="dlx-pick" role="group" aria-label={t("dlx.first.c1")}>
              {PICK.map((k) => <button key={k} type="button" aria-pressed={chosen === k} aria-label={t("lx.steps.pick", { name: CAST[k].name })} className={chosen === k ? "is-on" : ""} onClick={() => { setChosen(k); toast(t("dlx.first.picked")); }}><Companion id={CAST[k].id} mood={chosen === k ? "wave" : "idle"} size={64} lazy /></button>)}
            </div>
          </li>
          <li className="lx-card dlx-fm ln-reveal">
            <h3>{t("dlx.first.c2")}</h3><p>{t("dlx.first.c2p")}</p>
            <ul className="dlx-conn">
              {TOOLS.map((n) => <li key={n}>{n}{linked.includes(n) ? <span className="is-ok">{t("dlx.first.linked")}</span> : <button type="button" onClick={() => setLinked((l) => [...l, n])} aria-label={t("dlx.first.linkTool", { name: n })}>{t("dlx.first.link")}</button>}</li>)}
            </ul>
            <DemoTag label={t("lp.example")} />
          </li>
          <li className="lx-card dlx-fm ln-reveal">
            <h3>{t("dlx.first.c3")}</h3><p>{t("dlx.first.c3p")}</p>
            <div className="dlx-miss">
              <p className="dlx-u">{t("dlx.first.ask")}</p>
              <div className="dlx-bt"><Companion id={CAST.sage.id} mood="joy" size={46} lazy /><p>{t("dlx.first.answer")}</p></div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}
