/**
 * « Mode équipe »: humans and bots in one channel (an illustrated example), messages arriving one by one while on
 * screen (all of them, still, under reduced motion), and the places a task can come from.
 */
import { Fragment, useRef, useState } from "react";
import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST, type CastKey } from "./data";
import { Companion, DemoTag, Heading, useEvery, useLive } from "./kit";

type Msg = { human: true; name: string; color: string; key: Key } | { human: false; who: CastKey; key: Key };
const MSGS: Msg[] = [
  { human: true, name: "Léa", color: "#b46ddb", key: "lx.team.m1" }, { human: false, who: "nimbus", key: "lx.team.m2" },
  { human: false, who: "mochi", key: "lx.team.m3" }, { human: true, name: "Marc", color: "#f17322", key: "lx.team.m4" },
  { human: false, who: "juno", key: "lx.team.m5" }, { human: false, who: "sage", key: "lx.team.m6" },
  { human: true, name: "Inès", color: "#1cafa8", key: "lx.team.m7" }, { human: false, who: "lumo", key: "lx.team.m8" },
];
const FROM: Key[] = ["lx.team.wa", "lx.team.mail", "lx.team.sms", "lx.team.slack", "lx.team.tg", "lx.team.voice"];

/** @mentions in the bots' words. */
const tags = (s: string) => s.split(/(@[\p{L}]+)/u).map((p, i) => (p.startsWith("@") ? <span key={i} className="lx-tag">{p}</span> : <Fragment key={i}>{p}</Fragment>));

export function TeamChannel() {
  const t = useT();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref);
  const [n, setN] = useState(reduced ? MSGS.length : 4);
  useEvery(live, 1700, () => setN((k) => (k >= MSGS.length + 1 ? 1 : k + 1)));
  const count = reduced ? MSGS.length : Math.min(n, MSGS.length);
  const shown = MSGS.slice(0, count).map((m, i) => ({ m, i })).slice(-6);
  return (
    <section className="lx-sec is-tint" aria-labelledby="lx-teamc-t">
      <div className="lx-wrap lx-team">
        <div>
          <Heading id="lx-teamc-t" eyebrow={t("lx.team.eyebrow")} title={t("lx.team.title")} grad={t("lx.team.grad")} lead={t("lx.team.lead")} center={false} />
          <ul className="lx-from">{FROM.map((k) => <li key={k}>{t(k)}</li>)}</ul>
          <p className="lx-fine">{t("lx.team.note")}</p>
        </div>
        <div ref={ref} className="lx-card lx-chan ln-reveal">
          <div className="lx-chh"># {t("lx.team.chan")}<DemoTag label={t("lp.example")} /><span aria-hidden="true"><i style={{ background: "#b46ddb" }}>L</i><i style={{ background: "#f17322" }}>M</i><i style={{ background: "#1cafa8" }}>I</i></span></div>
          <div className="lx-chb">
            {shown.map(({ m, i }) => (
              <div key={i} className="lx-cm">
                {m.human ? <div className="lx-av" style={{ background: m.color }} aria-hidden="true">{m.name[0]}</div> : <div className="lx-av"><Companion id={CAST[m.who].id} mood={i % 2 ? "talk" : "joy"} size={36} lazy /></div>}
                <div>
                  <b>{m.human ? m.name : CAST[m.who].name}{!m.human && <em>BOT</em>}<small>{`${String(9 + Math.floor(i / 3)).padStart(2, "0")}:${String((i * 7 + 4) % 60).padStart(2, "0")}`}</small></b>
                  <p>{tags(t(m.key))}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
