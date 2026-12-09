/**
 * « Six bots, un écran »: six chat panes advancing at the same time, each bot with its model (an illustrated example).
 * Each pane adds a line every second or so while the section is on screen, starts over when done; under reduced motion
 * every pane shows its whole run at once.
 */
import { useEffect, useRef, useState } from "react";
import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST, MODELS, ROLE, logoOf, type CastKey } from "./data";
import { Companion, DemoTag, Heading, useLive } from "./kit";

const PANES: { who: CastKey; model: number; color: string; key: string }[] = [
  { who: "sage", model: 1, color: "#b46ddb", key: "seo" }, { who: "juno", model: 0, color: "#f17322", key: "sales" },
  { who: "mint", model: 2, color: "#85d6a5", key: "calls" }, { who: "bento", model: 4, color: "#f59d83", key: "books" },
  { who: "mochi", model: 3, color: "#f1829f", key: "social" }, { who: "lumo", model: 5, color: "#f7c12c", key: "gems" },
];
const LINES = 5;

function Pane({ p, live, delay, start }: { p: (typeof PANES)[number]; live: boolean; delay: number; start: number }) {
  const t = useT();
  const reduced = useReducedMotion();
  const [k, setK] = useState(reduced ? LINES : start);
  useEffect(() => {
    if (reduced) { setK(LINES); return; }
    if (!live) return;
    const id = window.setTimeout(() => setK(k >= LINES ? 0 : k + 1), k >= LINES ? 2600 : k === 0 ? delay : 900 + Math.random() * 900);
    return () => window.clearTimeout(id);
  }, [k, live, reduced, delay]);
  const c = CAST[p.who];
  const lines = Array.from({ length: Math.min(k, LINES) }, (_, i) => t(`lx.mc.${p.key}${i + 1}` as Key));
  const done = k >= LINES;
  return (
    <div className="lx-card lx-mcp" style={{ "--c": p.color } as React.CSSProperties}>
      <div className="lx-mch">
        <Companion id={c.id} mood={done ? "joy" : k ? "talk" : "idle"} size={38} lazy />
        <div><b>{c.name} · {t(ROLE[c.role])}</b><small>● {t("lx.app.working")}</small></div>
        <em><img src={logoOf(MODELS[p.model])} alt="" width={16} height={16} />{MODELS[p.model].name}</em>
      </div>
      <div className="lx-mcb">{lines.slice(-5).map((s, i) => <div key={i} className={s.startsWith("✓") ? "is-ok" : ""}>{s}</div>)}</div>
    </div>
  );
}

export function Multichat() {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref, "100px");
  return (
    <section className="lx-sec is-tint" aria-labelledby="lx-mc-t">
      <div className="lx-wrap">
        <Heading id="lx-mc-t" eyebrow={t("lx.mc.eyebrow")} title={t("lx.mc.title")} grad={t("lx.mc.grad")} lead={t("lx.mc.lead")} />
        <div className="lx-demo-row"><DemoTag label={t("lp.example")} /></div>
        <div ref={ref} className="lx-mc" aria-hidden="true">{PANES.map((p, i) => <Pane key={p.key} p={p} live={live} delay={i * 350 + 300} start={2 + (i % 3)} />)}</div>
      </div>
    </section>
  );
}
