/** « Tu gardes la main. Toujours. »: approval before acting (a working example), protected access, everything logged. */
import { useT, type Key } from "../../i18n";
import { Heading, useToast } from "./kit";

export function Security() {
  const t = useT();
  const toast = useToast();
  return (
    <section id="securite" className="lx-sec" aria-labelledby="lx-sec-t">
      <div className="lx-wrap">
        <Heading id="lx-sec-t" eyebrow={t("ln.safe.kicker")} title={t("lx.sec.title")} grad={t("lx.sec.grad")} lead={t("lx.sec.lead")} />
        <div className="lx-secg">
          <article className="lx-card lx-sc3 ln-reveal">
            <h3>{t("lx.sec.c1")}</h3><p>{t("lx.sec.c1p")}</p>
            <div className="lx-apr is-full"><b>{t("lx.sec.ask")}</b><div className="lx-row"><button type="button" className="is-y" onClick={() => toast(t("lx.sec.toast"))}>{t("lx.app.approve")}</button><button type="button" className="is-n">{t("lx.sec.refuse")}</button></div></div>
          </article>
          <article className="lx-card lx-sc3 ln-reveal">
            <h3>{t("lx.sec.c2")}</h3><p>{t("lx.sec.c2p")}</p>
            <ul className="lx-lock">{["Gmail", "Shopify", t("lx.sec.bank")].map((n) => <li key={n}>{n}<em>🔒 {t("lx.sec.safe")}</em></li>)}</ul>
          </article>
          <article className="lx-card lx-sc3 ln-reveal">
            <h3>{t("lx.sec.c3")}</h3><p>{t("lx.sec.c3p")}</p>
            <ul className="lx-log">{["09:12", "09:14", "09:15", "09:21"].map((h, i) => <li key={h}><small>{h}</small>{t(`lx.sec.l${i + 1}` as Key)}</li>)}</ul>
          </article>
        </div>
      </div>
    </section>
  );
}
