/**
 * « Sur ton téléphone »: the promise of approving from anywhere, a decorative code beside this page's real address
 * (open it on the phone), two buttons to the iPhone and Android cards (Safari, the APK: no store has the app yet),
 * and a phone where Juno asks to send four follow-ups (an illustrated example, its « Approuver » works).
 */
import { useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { DOWNLOAD_PATH } from "../../lib/platform";
import { CAST } from "../landing/data";
import { Companion, DemoTag, Heading, useInView, useLt, useToast } from "../landing/kit";

/** A code-like pattern (decorative, not a scannable code): three corner squares and a fixed scatter. */
function Pattern() {
  const cells = useMemo(() => {
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const out: boolean[] = [];
    for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
      const f = (a: number, b: number) => x >= a && x < a + 7 && y >= b && y < b + 7;
      if (f(0, 0) || f(14, 0) || f(0, 14)) { const lx = x < 7 ? x : x - 14, ly = y < 7 ? y : y - 14; out.push(lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4)); }
      else out.push(r() < 0.48);
    }
    return out;
  }, []);
  return <div className="dlx-code" aria-hidden="true">{cells.map((on, i) => <i key={i} className={on ? "" : "is-w"} />)}</div>;
}

export function Phone() {
  const t = useT();
  const lt = useLt();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true });
  const [sent, setSent] = useState(false);
  const juno = CAST.juno;
  const here = typeof window !== "undefined" ? `${window.location.host}${DOWNLOAD_PATH}` : DOWNLOAD_PATH;
  return (
    <section className="lx-sec is-sky" aria-labelledby="dl-phone-t">
      <div className="lx-wrap dlx-mobg">
        <div>
          <Heading id="dl-phone-t" eyebrow={t("dlx.phone.eyebrow")} title={t("dlx.phone.title")} grad={t("dlx.phone.grad")} lead={t("dlx.phone.lead")} center={false} />
          <div className="dlx-qr"><Pattern /><p>{lt("dlx.phone.open")} <b translate="no">{here}</b></p></div>
          <div className="lx-ctas is-left"><a className="lx-btn" href="#os-ios">iPhone (Safari)</a><a className="lx-btn is-o" href="#os-android">Android (APK)</a></div>
        </div>
        <div ref={box} className="lx-phone ln-reveal" aria-label={t("dlx.phone.mock")} role="group">
          <div>
            <div className="lx-ph"><Companion id={juno.id} mood={sent ? "joy" : "talk"} size={44} /><div><b>Juno · {t("lx.role.sales")}</b><small>● {t("lx.app.working")}</small></div><DemoTag label={t("lp.example")} /></div>
            <div className="lx-pb">
              {seen && <><div className="lx-msg is-b">{t("lx.job.sales.c1")}</div><div className="lx-msg is-b">{t("lx.job.sales.c2")}</div>
                <div className="lx-apr">
                  <b>{t("lx.job.sales.ask")}</b>
                  {sent ? <p className="lx-ok">{t("lx.jobs.go")}</p> : <div className="lx-row"><button type="button" className="is-y" onClick={() => { setSent(true); toast(t("lx.app.toastSent")); }}>{t("lx.app.approve")}</button><button type="button" className="is-n">{t("lx.jobs.later")}</button></div>}
                </div></>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
