/** « Plus qu'un chat. Une vraie équipe. »: a classic AI chat next to the product, feature by feature. */
import { useT, type Key } from "../../i18n";
import { Heading, useLt } from "./kit";

const ROWS: [Key, boolean][] = [["lx.cmp.r1", true], ["lx.cmp.r2", false], ["lx.cmp.r3", false], ["lx.cmp.r4", false], ["lx.cmp.r5", false], ["lx.cmp.r6", false], ["lx.cmp.r7", false], ["lx.cmp.r8", false], ["lx.cmp.r9", false], ["lx.cmp.r10", false]];

export function Compare() {
  const t = useT();
  const lt = useLt();
  const mark = (yes: boolean) => yes ? <span className="is-y"><span aria-hidden="true">✓</span><span className="sr-only">{t("lx.cmp.yes")}</span></span> : <span className="is-n"><span aria-hidden="true">—</span><span className="sr-only">{t("lx.cmp.no")}</span></span>;
  return (
    <section className="lx-sec is-pearl2" aria-labelledby="lx-cmp-t">
      <div className="lx-wrap">
        <Heading id="lx-cmp-t" eyebrow={t("lx.cmp.eyebrow")} title={t("lx.cmp.title")} grad={t("lx.cmp.grad")} />
        <table className="lx-card lx-cmp ln-reveal">
          <thead><tr className="lx-cr is-h"><td /><th scope="col">{t("lx.cmp.chat")}</th><th scope="col" className="is-us">{lt("lx.cmp.us")}</th></tr></thead>
          <tbody>{ROWS.map(([k, chat]) => <tr key={k} className="lx-cr"><th scope="row">{t(k)}</th><td>{mark(chat)}</td><td>{mark(true)}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
