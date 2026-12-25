/**
 * « Une phrase. Une routine pour toujours. »: a sentence types itself, then the routine it makes appears step by step
 * (when, who, what, you); beside it, the team's week in a calendar (weekday and hour names from Intl, in the page's
 * language). Cycles through three sentences while on screen; under reduced motion the first one is shown whole.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { intlTag, useLocale, useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST, ROLE, type CastKey } from "./data";
import { Companion, Heading, useInView, usePageVisible } from "./kit";

const SAYS: { text: Key; when: Key; who: CastKey; does: Key; you: Key }[] = [
  { text: "lx.auto.s1", when: "lx.auto.s1w", who: "tao", does: "lx.auto.s1d", you: "lx.auto.s1y" },
  { text: "lx.auto.s2", when: "lx.auto.s2w", who: "juno", does: "lx.auto.s2d", you: "lx.auto.s2y" },
  { text: "lx.auto.s3", when: "lx.auto.s3w", who: "lumo", does: "lx.auto.s3d", you: "lx.auto.s3y" },
];
/** day-hour → who, what, soft colour. */
const EVENTS: Record<string, [CastKey, Key, string]> = {
  "0-0": ["sage", "lx.auto.evSeo", "#ead9f7"], "1-0": ["sage", "lx.auto.evSeo", "#ead9f7"], "2-0": ["sage", "lx.auto.evSeo", "#ead9f7"], "3-0": ["sage", "lx.auto.evSeo", "#ead9f7"], "4-0": ["sage", "lx.auto.evSeo", "#ead9f7"],
  "0-1": ["juno", "lx.auto.evSales", "#ffe3d6"], "1-1": ["juno", "lx.auto.evFollow", "#ffe3d6"], "3-1": ["juno", "lx.auto.evFollow", "#ffe3d6"], "2-1": ["mint", "lx.auto.evCalls", "#d8f3e3"],
  "4-2": ["bento", "lx.auto.evBills", "#ffe9d9"], "0-2": ["mochi", "lx.auto.evInsta", "#fde0e8"], "2-2": ["mochi", "lx.auto.evLinked", "#fde0e8"], "4-1": ["mochi", "lx.auto.evStats", "#fde0e8"],
  "5-1": ["lumo", "lx.auto.evGems", "#fdf1c4"], "1-3": ["nox", "lx.auto.evWatch", "#dfe5f5"], "3-3": ["nox", "lx.auto.evWatch", "#dfe5f5"], "6-2": ["nimbus", "lx.auto.evWeek", "#dbe9f8"], "5-3": ["bento", "lx.auto.evBackup", "#ffe9d9"],
};
const HOURS = [8, 12, 18, 22];

export function Automations() {
  const t = useT();
  const loc = useLocale();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const shown = usePageVisible();
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState(0);
  const [steps, setSteps] = useState(0);
  const say = SAYS[at];
  const text = t(say.text);
  useEffect(() => {
    if (reduced) { setTyped(text.length); setSteps(4); return; }
    if (!seen || !shown) return;
    let c = typed, s = steps, id = 0;
    const tick = () => {
      if (c < text.length) { setTyped(++c); id = window.setTimeout(tick, 32); return; }
      if (s < 4) { setSteps(++s); id = window.setTimeout(tick, s === 1 ? 300 : 350); return; }
      id = window.setTimeout(() => { setTyped(0); setSteps(0); setAt((i) => (i + 1) % SAYS.length); }, 4200);
    };
    id = window.setTimeout(tick, 32);
    return () => window.clearTimeout(id);
  }, [at, seen, shown, reduced, text]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => { const f = new Intl.DateTimeFormat(intlTag(loc), { weekday: "short" }); return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 11, 7 + i, 12)))); }, [loc]);
  const hours = useMemo(() => { const f = new Intl.DateTimeFormat(intlTag(loc), { hour: "numeric" }); return HOURS.map((h) => f.format(new Date(2026, 11, 7, h))); }, [loc]);
  const flow: [Key, React.ReactNode][] = [
    ["lx.auto.when", t(say.when)],
    ["lx.auto.who", <><Companion id={CAST[say.who].id} size={26} lazy />{CAST[say.who].name} · {t(ROLE[CAST[say.who].role])}</>],
    ["lx.auto.does", t(say.does)],
    ["lx.auto.you", t(say.you)],
  ];
  return (
    <section id="auto" className="lx-sec" aria-labelledby="lx-auto-t">
      <div className="lx-wrap">
        <Heading id="lx-auto-t" eyebrow={t("lx.auto.eyebrow")} title={t("lx.auto.title")} grad={t("lx.auto.grad")} lead={t("lx.auto.lead")} />
        <div ref={ref} className="lx-auto">
          <div className="lx-card lx-say ln-reveal">
            <h3>{t("lx.auto.write")}</h3>
            <p className="lx-sayin">{text.slice(0, typed)}<i aria-hidden="true" /></p>
            <ol className="lx-flow">{flow.map(([k, v], i) => <li key={k} className={i < steps ? "is-on" : ""}><b>{t(k)}</b>{v}</li>)}</ol>
          </div>
          <div className="lx-card lx-cal ln-reveal">
            <h3>{t("lx.auto.week")}</h3>
            <div className="lx-cal-scroll lx-clip">
              <div className="lx-calg">
                <small />{days.map((d) => <span key={d}>{d}</span>)}
                {hours.map((h, r) => [
                  <small key={`h${r}`}>{h}</small>,
                  ...days.map((_, c) => {
                    const e = EVENTS[`${c}-${r}`];
                    return <div key={`${c}-${r}`} className="lx-slot">{e && <div className="lx-ev2" style={{ background: e[2] }}><Companion id={CAST[e[0]].id} size={24} lazy />{t(e[1])}</div>}</div>;
                  }),
                ])}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
