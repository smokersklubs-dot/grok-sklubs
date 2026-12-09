/** « Pour les équipes »: the product for a company — always on, shared or personal, your tools, set up with you. */
import { useT, type Key } from "../../i18n";
import type { CompanionMood } from "../character/companion";
import { CAST, type CastKey } from "./data";
import { Companion, Heading, useLt } from "./kit";

const CARDS: [CastKey, CompanionMood][] = [["nimbus", "joy"], ["mint", "love"], ["bento", "wink"], ["lumo", "peace"]];

export function Teams({ onContact }: { onContact: () => void }) {
  const t = useT();
  const lt = useLt();
  return (
    <section className="lx-sec" aria-labelledby="lx-teams-t">
      <div className="lx-wrap">
        <Heading id="lx-teams-t" eyebrow={t("lx.teams.eyebrow")} title={lt("lx.teams.title")} grad={t("lx.teams.grad")} lead={t("lx.teams.lead")} />
        <div className="lx-secg is-4">
          {CARDS.map(([c, m], i) => (
            <article key={c} className="lx-card lx-sc3 ln-reveal">
              <Companion id={CAST[c].id} mood={m} size={64} lazy />
              <h3>{t(`lx.teams.t${i + 1}` as Key)}</h3><p>{lt(`lx.teams.p${i + 1}` as Key)}</p>
            </article>
          ))}
        </div>
        <div className="lx-ctas"><button type="button" className="lx-btn" onClick={onContact}>{t("lx.teams.cta")}</button></div>
      </div>
    </section>
  );
}
