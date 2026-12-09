/** « Une question avant d'installer ? »: the install questions people ask, as native disclosure widgets. */
import { useT, type Key } from "../../i18n";
import { Heading, useLt } from "../landing/kit";

export function Help() {
  const t = useT();
  const lt = useLt();
  return (
    <section className="lx-sec is-pearl2" aria-labelledby="dl-help-t">
      <div className="lx-wrap lx-faqg">
        <Heading id="dl-help-t" eyebrow={t("dlx.help.eyebrow")} title={t("dlx.help.title")} grad={t("dlx.help.grad")} lead={t("dlx.help.lead")} center={false} />
        <div className="ln-reveal">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <details key={i} className="lx-faq" open={i === 1}>
              <summary>{lt(`dlx.faq.q${i}` as Key)}</summary>
              <p>{lt(`dlx.faq.a${i}` as Key)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
