/** « Bonjour » in ten languages, changing by itself while on screen (a button picks one and holds it a while). */
import { useRef, useState } from "react";
import { LOCALES, useT } from "../../i18n";
import { CAST, HELLOS } from "./data";
import { Companion, useEvery, useLive } from "./kit";

export function Hello() {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const live = useLive(ref);
  const [at, setAt] = useState(0);
  const hold = useRef(0);
  useEvery(live, 1700, () => { if (Date.now() > hold.current) setAt((i) => (i + 1) % HELLOS.length); });
  const h = HELLOS[at];
  return (
    <section ref={ref} className="lx-sec lx-hello is-pearl2" aria-labelledby="lx-hello-t">
      <div className="lx-wrap">
        <Companion id={CAST.nimbus.id} mood="wave" size={160} className="lx-hb" alt={t("lx.hello.alt")} lazy />
        <h2 id="lx-hello-t" className="lx-hw" lang={h.lang}><span key={h.lang}>{h.word}</span></h2>
        <p className="lx-lead">{t("lx.hello.lead", { n: LOCALES.length })}</p>
        <div className="lx-langs" role="group" aria-label={t("lx.hello.pick")}>
          {HELLOS.map((l, i) => <button key={l.lang} type="button" lang={l.lang} aria-pressed={i === at} className={i === at ? "is-on" : ""} onClick={() => { setAt(i); hold.current = Date.now() + 6000; }}>{l.name}</button>)}
        </div>
      </div>
    </section>
  );
}
