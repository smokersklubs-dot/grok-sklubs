/** The last call: a card over two slow rows of companions (still pictures, decorative), and the page's footer. */
import { useMemo, type ReactNode } from "react";
import { BRAND } from "../../brand";
import { COMPANION_IDS } from "../../types";
import { useT } from "../../i18n";
import { companionSrc } from "../character/companion";
import { CAST } from "./data";
import { Companion } from "./kit";

export function Final({ onSignup, go }: { onSignup: () => void; go: (id: string) => void }) {
  const t = useT();
  const rows = useMemo(() => [0, 1, 2].map((r) => COMPANION_IDS.filter((_, i) => i % 3 === r).slice(0, 26)), []);
  return (
    <section className="lx-final" aria-labelledby="lx-final-t">
      <div className="lx-rows lx-clip" aria-hidden="true">
        {rows.map((ids, r) => <div key={r}>{[...ids, ...ids].map((id, i) => <i key={i}><img src={companionSrc(id, 96)} alt="" width={68} height={68} loading="lazy" decoding="async" /></i>)}</div>)}
      </div>
      <div className="lx-card lx-fcard ln-reveal">
        <Companion id={CAST.nimbus.id} mood="wave" size={130} alt={t("lx.final.alt")} lazy />
        <h2 id="lx-final-t" className="lx-h2">{t("lx.final.title")} <span className="lx-g">{t("lx.final.grad")}</span></h2>
        <p className="lx-lead">{t("lx.final.lead")}</p>
        <div className="lx-ctas">
          <button type="button" className="lx-btn" onClick={onSignup}>{t("lp.signUpFree")}<span className="lx-arr" aria-hidden="true">→</span></button>
          <a className="lx-btn is-o" href="#app" onClick={(e) => { e.preventDefault(); go("app"); }}>{t("lx.final.again")}</a>
        </div>
      </div>
    </section>
  );
}

/** The dark footer of the public pages (landing and /telecharger): the name and promise, sections, downloads, legal links, the notices. */
export function Foot({ product, legal, get }: { product: ReactNode; legal: ReactNode; get?: ReactNode }) {
  const t = useT();
  return (
    <footer className="lx-foot">
      <div className="lx-fg">
        <div><p className="lx-flogo">{BRAND}</p><p>{t("lp.foot.tag")}</p><p className="lx-fine">{t("ln.foot.indep")}</p></div>
        <nav aria-label={t("lx.foot.product")}><h2>{t("lx.foot.product")}</h2>{product}</nav>
        <nav aria-label={t("ln.nav.download")}><h2>{t("ln.nav.download")}</h2>{get ?? <><a href="#download">{t("lx.foot.apps")}</a><a href="/telecharger">{t("lp.foot.apps")}</a></>}</nav>
        <nav aria-label={t("lx.foot.legal")}><h2>{t("lx.foot.legal")}</h2>{legal}</nav>
      </div>
      <div className="lx-fb"><span>© {new Date().getFullYear()} {BRAND}</span><span>{t("lx.foot.notice")}</span></div>
    </footer>
  );
}
