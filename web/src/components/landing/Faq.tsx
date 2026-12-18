/** « Tes questions, nos réponses »: the questions people ask, as native disclosure widgets. */
import { useT, type Key } from "../../i18n";
import { Heading, useLt } from "./kit";

export function Faq() {
  const t = useT();
  const lt = useLt();
  return (
    <section id="faq" className="lx-sec" aria-labelledby="lx-faq-t">
      <div className="lx-wrap lx-faqg">
        <Heading id="lx-faq-t" eyebrow={t("ln.faq.kicker")} title={t("lx.faq.title")} grad={t("lx.faq.grad")} lead={t("lx.faq.lead")} center={false} />
        <div className="ln-reveal">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <details key={i} className="lx-faq" open={i === 1}>
              <summary>{lt(`lx.faq.q${i}` as Key)}</summary>
              <p>{lt(`lx.faq.a${i}` as Key)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
