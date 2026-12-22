/** « Ton équipe dans ta poche »: a lock screen with the bots' notifications and an incoming call (illustrations). */
import { useMemo } from "react";
import { intlTag, useLocale, useT, type Key } from "../../i18n";
import { CAST, type CastKey } from "./data";
import { Companion, Heading, useLt } from "./kit";

const NOTES: [CastKey, Key][] = [["juno", "lx.mob.n1"], ["lumo", "lx.mob.n2"], ["sage", "lx.mob.n3"]];

export function Mobile({ go }: { go: (id: string) => void }) {
  const t = useT();
  const lt = useLt();
  const loc = useLocale();
  const day = useMemo(() => new Intl.DateTimeFormat(intlTag(loc), { weekday: "long", day: "numeric", month: "long" }).format(new Date(2026, 11, 8, 12)), [loc]);
  const toDl = (e: React.MouseEvent) => { e.preventDefault(); go("download"); };
  return (
    <section className="lx-sec is-sky" aria-labelledby="lx-mob-t">
      <div className="lx-wrap lx-mob">
        <div>
          <Heading id="lx-mob-t" eyebrow={t("lx.mob.eyebrow")} title={t("lx.mob.title")} grad={t("lx.mob.grad")} lead={t("lx.mob.lead")} center={false} />
          <ul className="lx-ul">{[1, 2, 3, 4].map((i) => <li key={i}><i aria-hidden="true">✓</i>{t(`lx.mob.l${i}` as Key)}</li>)}</ul>
          <div className="lx-ctas is-left"><a className="lx-btn" href="#download" onClick={toDl}>iPhone (Safari)</a><a className="lx-btn is-o" href="#download" onClick={toDl}>Android (APK)</a></div>
        </div>
        <div className="lx-phones ln-reveal" aria-hidden="true">
          <div className="lx-phone"><div className="lx-lockscr">
            <p className="lx-time">9:41</p><p className="lx-day">{day}</p>
            {NOTES.map(([c, k]) => <div key={k} className="lx-notif"><Companion id={CAST[c].id} size={38} lazy /><div><b>{CAST[c].name}</b>{t(k)}</div></div>)}
          </div></div>
          <div className="lx-phone"><div className="lx-incall">
            <small>{lt("lx.mob.call")}</small>
            <Companion id={CAST.mint.id} mood="wave" size={170} lazy />
            <b>Mint</b><span>{t("lx.mob.quote")}</span>
            <div className="lx-acts"><i>✆</i><i>✆</i></div>
          </div></div>
        </div>
      </div>
    </section>
  );
}
