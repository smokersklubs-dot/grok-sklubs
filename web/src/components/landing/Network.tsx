/**
 * « Ils se parlent. Tu regardes. »: the team network. This part is in the landing chunk and holds what must be there
 * at once: the heading, the mission field (a real form: a mission cascades from the lead to the whole team) with its
 * suggestions, the feed of what happens (a polite live region) and the stage's reserved box. The moving stage itself
 * (NetworkStage.tsx, DOM nodes + SVG links) is its own chunk, fetched after the first paint once the section is near.
 */
import { Suspense, lazy, useCallback, useRef, useState } from "react";
import { colon, useLocale, useT, type Key } from "../../i18n";
import { DemoTag, Heading, useInView, useToast } from "./kit";
import type { NetFeed } from "./networkEngine";

const NetworkStage = lazy(() => import("./NetworkStage"));
const CHIPS: Key[] = ["lx.net.c1", "lx.net.c2", "lx.net.c3"];

export function Network() {
  const t = useT();
  const sep = colon(useLocale());
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const near = useInView(box, { margin: "600px", once: true });
  const cascade = useRef<((text: string) => void) | null>(null);
  const register = useCallback((fn: ((text: string) => void) | null) => { cascade.current = fn; }, []);
  const [feed, setFeed] = useState<(NetFeed & { id: number })[]>([]);
  const seq = useRef(0);
  const onFeed = useCallback((f: NetFeed) => setFeed((list) => [{ ...f, id: ++seq.current }, ...list].slice(0, 5)), []);
  const [text, setText] = useState("");
  const launch = (s: string) => { cascade.current?.(s); toast(t("lx.net.toast")); };
  return (
    <section id="equipe" className="lx-sec is-tint" aria-labelledby="lx-team-t">
      <div className="lx-wrap lx-netg">
        <div>
          <Heading id="lx-team-t" eyebrow={t("lx.net.eyebrow")} title={t("lx.net.title")} grad={t("lx.net.grad")} lead={t("lx.net.lead")} center={false} />
          <form className="lx-mission" onSubmit={(e) => { e.preventDefault(); launch(text.trim() || t(CHIPS[2])); setText(""); }}>
            <label htmlFor="lx-mission" className="sr-only">{t("lx.net.label")}</label>
            <input id="lx-mission" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("lx.net.ph")} autoComplete="off" maxLength={120} />
            <button type="submit">{t("lx.net.go")}</button>
          </form>
          <div className="lx-chips">{CHIPS.map((k) => <button key={k} type="button" onClick={() => launch(t(k))}>{t(k)}</button>)}</div>
          <ul className="lx-feed is-net" aria-live="polite" aria-label={t("lx.net.feed")}>
            {feed.map((f) => <li key={f.id} className="lx-ev"><img src={f.icon} alt="" width={28} height={28} />{f.who ? <span><b>{f.who}</b>{sep}{f.text}</span> : <span>{f.text}</span>}</li>)}
          </ul>
        </div>
        <div ref={box} className="lx-stage-box">
          <DemoTag label={t("lx.sim")} />
          {near ? <Suspense fallback={<div className="lx-stage" />}><NetworkStage onFeed={onFeed} register={register} /></Suspense> : <div className="lx-stage" />}
        </div>
      </div>
    </section>
  );
}
