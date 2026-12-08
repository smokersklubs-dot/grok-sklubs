/**
 * « Sklubot au travail »: the scroll-driven demo window of the landing page (lazy chunk, LandingWork.tsx). A window of
 * the app, drawn with the app's own look — the sidebar in the app's order (Sidebar.tsx: Aujourd'hui, Commandement,
 * À toi, Documents partagés, Tâches, the lead's tile, the team), our characters (Character.tsx), ink bubbles for the
 * owner and ruled replies for the bots — plays a scripted scenario (lib/workDemo.ts) as the visitor scrolls.
 *
 * What it shows only exists in Sklubot: a team lead that plans and remembers, durable tasks, hand-offs to teammates
 * that work in parallel (bot_message with wait, server/src/agent/team.ts), web research, documents, email, and the
 * owner's approval before anything irreversible. Nothing here is real data; the window carries « Démonstration ».
 *
 * Motion: ONE passive scroll listener, throttled to one rAF, reads the section's box and writes a few CSS variables
 * (--rise, --fold, --fade, --intro) and two texts (the message being typed, the timers) straight into the DOM; React
 * re-renders only when the beat changes (about twenty times over the whole section). Everything that moves is a
 * transform, an opacity or a clip-path. The listener runs only while the section is near the screen. Under reduced
 * motion there is no listener: the final state, still.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useT, type Key } from "../i18n";
import { B, FINAL_BEAT, TIMERS, beatAt, doneAt, motionAt, progressOf, stepAt, timerAt, typedAt } from "../lib/workDemo";
import type { CharacterState } from "../lib/botState";
import type { Character as CharacterLook } from "../types";
import { DEFAULT_CHARACTER } from "../types";
import { Character } from "./Character";
import { Icon, type IconName } from "./Icon";
import "../styles/workdemo.css";

interface Look { name: string; role: Key; shape: string; color: string; character: Partial<CharacterLook> }
const look = (name: string, role: Key, shape: string, color: string, character: Partial<CharacterLook>): Look =>
  ({ name, role, shape, color, character: { ...DEFAULT_CHARACTER, followCursor: false, euphoria: false, shout: false, cheeks: false, ...character } });
/** The made-up team. The characters keep their own colours (Character.tsx); only the window around them is Palette H. */
const LEAD = look("Lina", "ln.work.role.lead", "mochi", "sky", { eyes: "round", accessory: "headset", cheeks: true });
const ATLAS = look("Atlas", "ln.work.role.research", "squircle", "teal", { eyes: "oval", accessory: "antenna" });
const NOVA = look("Nova", "ln.work.role.sales", "egg", "plum", { eyes: "dot", accessory: "bow", cheeks: true });
const BASILE = look("Basile", "ln.work.role.support", "pebble", "amber", { type: "dots" });
const IRIS = look("Iris", "ln.work.role.writing", "cloud", "rose", { eyes: "wide", accessory: "sprout" });

const RESEARCH_STEPS: Key[] = ["ln.work.job.research", "ln.work.r2", "ln.work.r3"];
const SALES_STEPS: Key[] = ["ln.work.s1", "ln.work.job.sales", "ln.work.s3"];

const PHONE = "(max-width: 720px)";
const subscribe = (cb: () => void) => { const m = window.matchMedia(PHONE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);

function Face({ b, size, state = "idle" }: { b: Look; size: number; state?: CharacterState }) {
  return <Character bot={{ shape: b.shape, color: b.color, name: b.name, character: b.character }} size={size} state={state} label={null} />;
}
const Dots = () => <span className="wd-dots"><i /><i /><i /></span>;

/** Which thread item holds the eye at each beat (the others step back a little). */
function focusOf(beat: number): string {
  if (beat >= B.approve) return "approve";
  if (beat >= B.result) return "result";
  if (beat >= B.wait) return "wait";
  if (beat >= B.hand2) return "hand2";
  if (beat >= B.hand1) return "hand1";
  if (beat >= B.task) return "task";
  if (beat >= B.meta) return "meta";
  if (beat >= B.plan) return "plan";
  return "ask";
}

export default function WorkDemo({ stage, section, still }: { stage: RefObject<HTMLDivElement | null>; section: RefObject<HTMLElement | null>; still: boolean }) {
  const t = useT();
  const phone = usePhone();
  const [beat, setBeat] = useState(still ? FINAL_BEAT : 0);
  const threadBox = useRef<HTMLDivElement>(null);
  const threadIn = useRef<HTMLDivElement>(null);
  const typed = useRef<HTMLSpanElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const timerA = useRef<HTMLSpanElement>(null);
  const timerB = useRef<HTMLSpanElement>(null);
  const ask = t("ln.work.ask");

  // The scroll driver.
  useEffect(() => {
    const st = stage.current, sec = section.current;
    if (!st || !sec) return;
    const write = (p: number) => {
      const m = motionAt(p);
      st.style.setProperty("--rise", m.rise.toFixed(4));
      st.style.setProperty("--fold", m.fold.toFixed(4));
      st.style.setProperty("--fade", m.fade.toFixed(4));
      st.style.setProperty("--intro", m.intro.toFixed(4));
      const n = typedAt(p, ask.length);
      if (typed.current) typed.current.textContent = ask.slice(0, n);
      composer.current?.classList.toggle("is-typing", n > 0);
      if (timerA.current) timerA.current.textContent = timerAt(p, TIMERS.research.a, TIMERS.research.b, TIMERS.research.seconds);
      if (timerB.current) timerB.current.textContent = timerAt(p, TIMERS.sales.a, TIMERS.sales.b, TIMERS.sales.seconds);
    };
    st.classList.add("has-demo");
    if (still) { write(0.8); setBeat(FINAL_BEAT); return () => st.classList.remove("has-demo"); }
    let raf = 0, last = -1, live = false;
    const frame = () => {
      raf = 0;
      const r = sec.getBoundingClientRect();
      const p = progressOf(r.top, r.height, window.innerHeight);
      write(p);
      const b = beatAt(p);
      if (b !== last) { last = b; setBeat(b); }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const listen = (on: boolean) => {
      if (on === live) return;
      live = on;
      if (on) { window.addEventListener("scroll", onScroll, { passive: true }); window.addEventListener("resize", onScroll); onScroll(); }
      else { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); }
    };
    frame();
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "undefined") listen(true);
    else { io = new IntersectionObserver((es) => listen(es.some((e) => e.isIntersecting)), { rootMargin: "200px 0px" }); io.observe(sec); }
    return () => { io?.disconnect(); listen(false); if (raf) cancelAnimationFrame(raf); st.classList.remove("has-demo"); };
  }, [stage, section, still, ask]);

  // The camera: the newest item sits at the bottom of the chat, older ones slide up (a transform, never a scroll).
  useLayoutEffect(() => {
    const box = threadBox.current, inner = threadIn.current;
    if (!box || !inner) return;
    const place = () => {
      const items = inner.querySelectorAll<HTMLElement>(".wd-item.is-on");
      const lastOn = items[items.length - 1];
      const bottom = lastOn ? lastOn.offsetTop + lastOn.offsetHeight : 0;
      const room = box.clientHeight - (phone ? 44 : 52);
      inner.style.setProperty("--cam", `${Math.min(0, Math.round(room - bottom))}px`);
    };
    place();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(box);
    ro?.observe(inner);
    return () => ro?.disconnect();
  }, [beat, phone]);

  const at = (name: keyof typeof B) => beat >= B[name];
  const focus = focusOf(beat);
  const item = (id: string, on: boolean) => `wd-item ${on ? "is-on" : ""} ${on && focus !== id ? "is-past" : ""}`;
  const working = at("hand1") && !at("back1");
  const workingB = at("hand2") && !at("back2");
  const done = doneAt(beat);
  const leadState: CharacterState = at("approve") ? "waiting" : at("wait") && !at("back2") ? "working" : at("sent") ? "thinking" : "idle";
  const leadTyping = (at("leadTyping") && !at("plan")) || (at("back2") && !at("result"));
  const role = (b: Look) => <span className="wd-role">{t(b.role)}</span>;

  // A teammate in the list: its character, a status dot, typing dots while it works, an unread counter once it is back.
  const row = (b: Look, opts: { busy?: boolean; unread?: number; preview: string }) => (
    <li className="wd-row" key={b.name}>
      <span className="wd-row-face"><Face b={b} size={34} state={opts.busy ? "working" : "idle"} />{opts.busy ? <span className="wd-dot is-busy" /> : opts.unread ? <span className="wd-dot is-unread" /> : null}</span>
      <span className="wd-row-text">
        <span className="wd-row-name"><b>{b.name}</b>{role(b)}</span>
        <span className="wd-row-prev">{opts.busy ? <><Dots />{t("cst.writing")}</> : <span>{opts.preview}</span>}</span>
      </span>
      {opts.unread ? <span className="wd-count">{opts.unread}</span> : null}
    </li>
  );
  const team = [
    { b: ATLAS, busy: working, unread: at("back1") ? 1 : 0, preview: at("back1") ? t("ln.work.prev.research") : t("cst.state.idle") },
    { b: NOVA, busy: workingB, unread: at("back2") ? 1 : 0, preview: at("back2") ? t("ln.work.prev.sales") : t("cst.state.idle") },
    { b: BASILE, busy: false, unread: 2, preview: t("ln.work.prev.support") },
    { b: IRIS, busy: false, unread: 0, preview: t("ln.work.prev.writing") },
  ];
  const leadPreview = at("approve") ? t("sidebar.status.attention") : at("sent") ? t("sidebar.workingPreview") : t("ln.work.prev.lead");
  const nav: { icon: IconName; label: string; count?: number }[] = [
    { icon: "sun", label: t("sidebar.today") },
    { icon: "users", label: t("sidebar.command") },
    { icon: "bell", label: t("inbox.title"), count: at("approve") ? 1 : 0 },
    { icon: "file", label: t("livedoc.title") },
    { icon: "tasks", label: t("sidebar.tasks"), count: at("task") ? 1 : 0 },
  ];

  // A teammate at work, inside « En attente de 2 bots »: live steps, a spinner, a small timer.
  const worker = (b: Look, steps: Key[], step: number, timer: RefObject<HTMLSpanElement | null>) => (
    <div className={`wd-worker ${step >= 3 ? "is-done" : ""}`}>
      <div className="wd-worker-top">
        <Face b={b} size={28} state={step >= 3 ? "idle" : "working"} />
        <b>{b.name}</b>{role(b)}
        <span className="wd-state">{step >= 3 ? <><Icon name="check" size={12} />{t("ln.work.finished")}</> : <><span className="wd-spin" />{t("ln.work.atWork")}</>}</span>
        <span className="wd-timer" ref={timer}>0:00</span>
      </div>
      <ol className="wd-steps">
        {steps.map((k, i) => (
          <li key={k} className={`${i <= step ? "is-on" : ""} ${i < step ? "is-done" : i === step ? "is-now" : ""}`}>
            {i < step ? <Icon name="check" size={12} /> : <span className="wd-step-dot" />}<span>{t(k)}</span>{i === step && <Dots />}
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className={`wd ${phone ? "is-phone" : ""} ${still ? "is-still" : ""}`} aria-hidden="true">
      <div className="wd-win">
        {!phone && (
          <aside className="wd-side">
            <div className="wd-brand"><img src="/icon.svg" width={22} height={22} alt="" />Sklubot<span className="wd-brand-icons"><Icon name="bell" size={16} /><Icon name="search" size={16} /><Icon name="plus" size={16} /><Icon name="sidebar" size={16} /></span></div>
            <ul className="wd-nav">{nav.map((n) => <li key={n.label}><Icon name={n.icon} size={17} /><span>{n.label}</span>{n.count ? <span className="wd-count">{n.count}</span> : null}</li>)}</ul>
            <div className="wd-tile">
              <span className="wd-row-face"><Face b={LEAD} size={52} state={leadState} />{at("approve") && <span className="wd-dot is-unread" />}</span>
              <b>{LEAD.name}</b>{role(LEAD)}
              <span className="wd-row-prev"><span>{leadPreview}</span></span>
            </div>
            <p className="wd-heading"><Icon name="chevronDown" size={11} />{t("sidebar.team")}</p>
            <ul className="wd-rows">{team.map((r) => row(r.b, r))}</ul>
          </aside>
        )}
        <div className="wd-main">
          <div className="wd-head">
            {phone && <span className="wd-menu"><Icon name="menu" size={18} /></span>}
            <span className="wd-head-who"><Face b={LEAD} size={26} state={leadState} /><b>{LEAD.name}</b>{role(LEAD)}</span>
            <span className="wd-tag">{t("ln.work.tag")}</span>
          </div>
          {phone && (
            <ul className="wd-strip">
              {team.map((r) => (
                <li key={r.b.name} className={r.busy ? "is-busy" : ""}>
                  <Face b={r.b} size={30} state={r.busy ? "working" : "idle"} />
                  {r.busy ? <span className="wd-strip-typing"><Dots /></span> : r.unread ? <span className="wd-count">{r.unread}</span> : null}
                  <span className="wd-strip-name">{r.b.name}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="wd-thread" ref={threadBox}>
            <div className={`wd-empty ${at("sent") ? "" : "is-on"}`}><Face b={LEAD} size={phone ? 56 : 72} state={leadState} /><b>{LEAD.name}</b>{role(LEAD)}<span>{t("ln.work.prev.lead")}</span></div>
            <div className="wd-thread-in" ref={threadIn}>
              <div className={`${item("ask", at("sent"))} wd-mine`}><p className="wd-bubble">{ask}</p></div>
              <div className={`${item("plan", at("plan"))} wd-bot`}>
                <p>{t("ln.work.plan")}</p>
                <ol className="wd-plan"><li>{t("ln.work.plan1")}</li><li>{t("ln.work.plan2")}</li><li>{t("ln.work.plan3")}</li></ol>
              </div>
              <div className={`${item("meta", at("meta"))} wd-meta`}><Icon name="brain" size={14} /><span>{t("ln.work.planMeta")}</span></div>
              <div className={`${item("task", at("task"))} wd-task`}>
                <span className="wd-task-icon"><Icon name="tasks" size={17} /></span>
                <span className="wd-task-text"><b>{t("ln.work.task")}</b><span>{t("ln.work.taskKind")} · {t(at("approve") ? "ln.work.taskReview" : "ln.work.taskRun")}</span></span>
                <span className="wd-task-count"><b>{done}</b>/4</span>
                <span className="wd-bar">{[0, 1, 2, 3].map((i) => <i key={i} className={i < done ? "is-on" : ""} />)}</span>
              </div>
              <div className={`${item("hand1", at("hand1"))} wd-hand`}><Icon name="send" size={14} /><span>{t("ln.work.hand", { name: ATLAS.name })}</span>{role(ATLAS)}<span className="wd-hand-job">{t("ln.work.job.research")}</span></div>
              <div className={`${item("hand2", at("hand2"))} wd-hand`}><Icon name="send" size={14} /><span>{t("ln.work.hand", { name: NOVA.name })}</span>{role(NOVA)}<span className="wd-hand-job">{t("ln.work.job.sales")}</span></div>
              <div className={`${item("wait", at("wait"))} wd-wait ${at("back2") ? "is-done" : ""}`}>
                <div className="wd-wait-head">
                  {at("back2") ? <Icon name="check" size={14} /> : <span className="wd-spin" />}
                  <b>{t(at("back2") ? "ln.work.waitingDone" : "ln.work.waiting")}</b>
                  <span className="wd-wait-task">{t("ln.work.task")} · {done}/4</span>
                </div>
                <div className="wd-workers">
                  {worker(ATLAS, RESEARCH_STEPS, stepAt(beat), timerA)}
                  {worker(NOVA, SALES_STEPS, stepAt(beat, true), timerB)}
                </div>
              </div>
              <div className={`${item("result", at("result"))} wd-bot`}>
                <p>{t("ln.work.result")}</p>
                <p className="wd-docs"><span><Icon name="globe" size={13} />{t("ln.work.doc1")}</span><span><Icon name="mail" size={13} />{t("ln.work.doc2")}</span></p>
              </div>
              <div className={`${item("approve", at("approve"))} wd-ask`}>
                <p className="wd-ask-from"><Icon name="hand" size={14} />{t("ln.work.askFrom", { name: LEAD.name })}</p>
                <p className="wd-ask-title">{t("ln.work.askTitle")}</p>
                <p className="wd-ask-warn"><Icon name="alert" size={13} />{t("ln.work.askWarn")}</p>
                <p className="wd-ask-actions"><span className="wd-btn">{t("ln.work.edit")}</span><span className="wd-btn is-accent">{t("ln.work.ok")}</span></p>
              </div>
            </div>
            <p className={`wd-typing ${leadTyping ? "is-on" : ""}`}><Dots />{LEAD.name} {t("cst.writing")}</p>
          </div>
          <div className="wd-composer" ref={composer}>
            <span className="wd-plus"><Icon name="plus" size={17} /></span>
            <span className="wd-field"><span className="wd-placeholder">{t("composer.placeholder", { name: LEAD.name })}</span><span className="wd-typed" ref={typed} /><span className="wd-caret" /></span>
            <span className="wd-send"><Icon name="arrowUp" size={17} /></span>
          </div>
        </div>
      </div>
      <p className="wd-tagline">{t("ln.work.tagline")}</p>
    </div>
  );
}
