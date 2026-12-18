/**
 * « Ton QG »: an interactive window of the app (a demonstration, said so): the sidebar's groups, the bot's header and
 * its four tabs — the discussion types itself and ends on a real « Approuver » button, « Ordinateur » fills a form with
 * a moving pointer, « Tâches » and « Mémoire » — and the live column of what the team just did. The data is invented
 * for the demo (clients, amounts, counters) and the window says « Démonstration ». Real buttons and tabs (keyboard
 * usable); the scripted parts start when the window comes on screen, the column ticks only while visible, and under
 * reduced motion everything is shown at once, still.
 */
import { useEffect, useRef, useState } from "react";
import { euros, useLocale, useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import type { CompanionMood } from "../character/companion";
import { CAST, ROLE, type CastKey } from "./data";
import { Companion, DemoTag, nodes, useEvery, useInView, useLive, useTimers, useToast } from "./kit";

type Tab = "chat" | "pc" | "tasks" | "mem";
const TABS: [Tab, Key][] = [["chat", "lx.app.tChat"], ["pc", "lx.app.tPc"], ["tasks", "lx.app.tTasks"], ["mem", "lx.app.tMem"]];
type Line = { kind: "u" | "b"; key: Key } | { kind: "typing" } | { kind: "ask" };
const SCRIPT: Line[] = [{ kind: "u", key: "lx.app.c1" }, { kind: "typing" }, { kind: "b", key: "lx.app.c2" }, { kind: "typing" }, { kind: "b", key: "lx.app.c3" }, { kind: "ask" }];
const QUOTES: [string, number][] = [["Atelier Morel", 1840], ["Studio Lune", 960], ["Café Bleu", 420], ["Maison Vert", 2300]];
const FEED: [CastKey, Key][] = [["sage", "lx.app.f1"], ["mint", "lx.app.f2"], ["lumo", "lx.app.f3"], ["bento", "lx.app.f4"], ["mochi", "lx.app.f5"], ["tao", "lx.app.f6"]];
const SIDE: [string, Key][][] = [
  [["☀️", "lx.app.today"], ["🛰️", "lx.app.command"], ["👁️", "lx.app.watchItem"]],
  [["✅", "lx.app.tasks"], ["💬", "lx.app.chats"], ["⚡", "lx.app.autos"]],
];
const TEAM: [CastKey, Key, string][] = [["juno", "lx.app.sJuno", "#f7c12c"], ["sage", "lx.app.sSage", "#1faa6a"], ["mint", "lx.app.sMint", "#1faa6a"], ["lumo", "lx.app.sLumo", "#b46ddb"]];
const CURSOR: [number, number][] = [[20, 40], [30, 30], [34, 46], [36, 62], [70, 24], [40, 80]];

function Chat({ run, onMood }: { run: number; onMood: (m: CompanionMood) => void }) {
  const t = useT();
  const toast = useToast();
  const reduced = useReducedMotion();
  const timers = useTimers();
  const [shown, setShown] = useState(0);
  const [sent, setSent] = useState(false);
  const loc = useLocale();
  useEffect(() => {
    timers.clear();
    setSent(false);
    if (!run) { setShown(0); return; }
    if (reduced) { setShown(SCRIPT.length); return; }
    setShown(0);
    let at = 0;
    SCRIPT.forEach((line, i) => {
      at += i === 0 ? 300 : SCRIPT[i - 1].kind === "typing" ? 1100 : SCRIPT[i - 1].kind === "u" ? 700 : 900;
      timers.later(() => { setShown(i + 1); onMood(line.kind === "ask" ? "idle" : "talk"); }, at);
    });
  }, [run, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = SCRIPT.slice(0, shown).filter((l, i) => l.kind !== "typing" || i === shown - 1);
  return (
    <>
      {lines.map((l, i) => l.kind === "typing" ? <div key={i} className="lx-typing" aria-hidden="true"><i /><i /><i /></div>
        : l.kind === "ask" ? (
          <div key={i} className="lx-apr">
            <b>{t("lx.app.apr")}</b>
            <ul>{QUOTES.map(([n, eur]) => <li key={n}>{n} · {euros(eur, loc, 0)}</li>)}</ul>
            {sent ? <p className="lx-ok">{t("lx.app.sent")}</p> : (
              <div className="lx-row">
                <button type="button" className="is-y" onClick={() => { setSent(true); onMood("joy"); toast(t("lx.app.toastSent")); timers.later(() => onMood("idle"), 2400); }}>{t("lx.app.approve")}</button>
                <button type="button" className="is-n">{t("lx.app.edit")}</button>
              </div>
            )}
          </div>
        ) : <div key={i} className={`lx-msg is-${l.kind}`}>{t(l.key)}</div>)}
      {shown >= SCRIPT.length && <div className="lx-comp" aria-hidden="true"><span>{t("lx.app.compose")}</span><b>{t("lx.app.send")}</b></div>}
    </>
  );
}

function Computer({ run }: { run: number }) {
  const t = useT();
  const loc = useLocale();
  const timers = useTimers();
  const [at, setAt] = useState(0);
  useEffect(() => { timers.clear(); setAt(0); CURSOR.forEach((_, i) => timers.later(() => setAt(i), i * 900)); }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const [x, y] = CURSOR[at];
  return (
    <div className="lx-screen" key={run}>
      <div className="lx-bar">◀ ▶ <u>crm.example.com/relances</u></div>
      <div className="lx-form">
        <b>{t("lx.app.newF")}</b>
        <label>{t("lx.app.fClient")}</label><div className="lx-fi"><span>Atelier Morel</span></div>
        <label>{t("lx.app.fSubject")}</label><div className="lx-fi"><span style={{ animationDelay: "1.2s" }}>{t("lx.app.vSubject")}</span></div>
        <label>{t("lx.app.fAmount")}</label><div className="lx-fi"><span style={{ animationDelay: "2.4s" }}>{euros(1840, loc, 0)}</span></div>
      </div>
      <div className="lx-tk"><div>{t("lx.app.k1")}</div><div>{t("lx.app.k2")}</div><div>{t("lx.app.k3")}</div></div>
      <svg className="lx-cur" viewBox="0 0 24 24" style={{ insetInlineStart: `${x}%`, top: `${y}%` }} aria-hidden="true"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#1d1a22" stroke="#fff" strokeWidth="1.5" /></svg>
      <span className="lx-live"><i />{t("lp.live")}</span>
      <span className="lx-take">{t("lx.app.take")}</span>
    </div>
  );
}

export function AppPreview() {
  const t = useT();
  const win = useRef<HTMLDivElement>(null);
  const seen = useInView(win, { once: true });
  const live = useLive(win);
  const [tab, setTab] = useState<Tab>("chat");
  const [run, setRun] = useState(0);
  const [mood, setMood] = useState<CompanionMood>("talk");
  const [feed, setFeed] = useState<number[]>([3, 2, 1, 0]);
  const [done, setDone] = useState(47);
  useEffect(() => { if (seen) setRun((n) => n || 1); }, [seen]);
  useEvery(live, 2600, () => { setFeed((f) => [(f[0] + 1) % FEED.length, ...f].slice(0, 6)); setDone((n) => n + 1); });
  const open = (id: Tab) => { setTab(id); setRun((n) => n + 1); };
  const juno = CAST.juno;
  return (
    <div ref={win} className="lx-app ln-reveal" role="group" aria-label={t("lx.app.label")}>
      <div className="lx-tb"><i /><i /><i /><span>{t("lx.app.window")}</span><DemoTag label={t("lx.demo")} /></div>
      <aside className="lx-side" aria-hidden="true">
        <div className="lx-srch">{t("lx.app.search")} <kbd>Ctrl K</kbd></div>
        <p className="lx-grp">{t("lx.app.gPilot")}</p>
        {SIDE[0].map(([e, k], i) => <div key={k} className={`lx-it${i === 0 ? " is-on" : ""}`}>{e} {t(k)}</div>)}
        <p className="lx-grp">{t("lx.app.gWork")}</p>
        {SIDE[1].map(([e, k], i) => <div key={k} className="lx-it">{e} {t(k)}{i === 0 && <span className="lx-n">12</span>}</div>)}
        <p className="lx-grp">{t("lx.app.gTeam")}</p>
        {TEAM.map(([c, k, dot]) => (
          <div key={c} className="lx-it"><Companion id={CAST[c].id} size={24} lazy /><div>{CAST[c].name}<small>{t(k)}</small></div><span className="lx-dot" style={{ background: dot }} /></div>
        ))}
        <p className="lx-grp">{t("lx.app.gRes")}</p>
        <div className="lx-it">📁 {t("lx.app.files")}</div><div className="lx-it">🧠 {t("lx.app.memory")}</div>
      </aside>
      <div className="lx-main">
        <div className="lx-mh">
          <Companion id={juno.id} mood={tab === "chat" ? mood : "idle"} size={40} />
          <div><b>{juno.name} · {t(ROLE[juno.role])}</b><small>● {t("lx.app.working")}</small></div>
          <div className="lx-tabs" role="tablist" aria-label={t("lx.app.tabs")}>
            {TABS.map(([id, k]) => <button key={id} type="button" role="tab" id={`lx-tab-${id}`} aria-selected={tab === id} aria-controls="lx-pane" className={tab === id ? "is-on" : ""} onClick={() => open(id)}>{t(k)}</button>)}
          </div>
        </div>
        <div id="lx-pane" className={`lx-pane is-${tab}`} role="tabpanel" aria-labelledby={`lx-tab-${tab}`}>
          {tab === "chat" && <Chat run={run} onMood={setMood} />}
          {tab === "pc" && <Computer run={run} />}
          {tab === "tasks" && (
            <div className="lx-kan">
              {([["lx.app.todo", [["bento", "lx.app.kb1"], ["mochi", "lx.app.kb2"]]], ["lx.app.doing", [["juno", "lx.app.kb3"], ["sage", "lx.app.kb4"]]], ["lx.app.done", [["mint", "lx.app.kb5"], ["lumo", "lx.app.kb6"]]]] as [Key, [CastKey, Key][]][]).map(([h, cards]) => (
                <div key={h}><h5>{t(h)}</h5>{cards.map(([c, k]) => <div key={k} className="lx-kc"><Companion id={CAST[c].id} size={26} lazy />{t(k)}</div>)}</div>
              ))}
            </div>
          )}
          {tab === "mem" && (
            <ul className="lx-mem">{[1, 2, 3, 4].map((i) => <li key={i}>{t(`lx.app.m${i}` as Key)}<small>{t(`lx.app.m${i}s` as Key)}</small></li>)}</ul>
          )}
        </div>
      </div>
      <aside className="lx-rp" aria-hidden="true">
        <h6>{t("lx.app.today")}</h6>
        <div className="lx-kpi">
          <div><b>{done}</b><span>{t("lx.app.kDone")}</span></div><div><b>3</b><span>{t("lx.app.kWait")}</span></div>
          <div><b>{t("lx.app.kSavedV")}</b><span>{t("lx.app.kSaved")}</span></div><div><b>1</b><span>{t("lx.app.kGem")}</span></div>
        </div>
        <h6>{t("lp.live")}</h6>
        <div className="lx-feed">
          {feed.map((f, i) => { const [c, k] = FEED[f]; return <div key={`${done - i}`} className="lx-ev"><Companion id={CAST[c].id} size={28} lazy /><span>{nodes(t(k, { name: "{name}" }), { name: <b>{CAST[c].name}</b> })}</span></div>; })}
        </div>
      </aside>
    </div>
  );
}
