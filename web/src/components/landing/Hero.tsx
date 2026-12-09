/**
 * The hero: the giant two-line promise, the lead and the calls to action, then seven big companions who follow the
 * pointer with their eyes (look_left / look_right loops), wave when touched and say a word in a bubble, a few floating
 * task chips, and two slow ribbons: the sites a bot can use from its own computer and the AI models it can think with.
 * The crew and the chips are decoration (hidden from screen readers); nothing moves while the hero is off screen, the
 * tab hidden, or under reduced motion (still pictures, no bubbles by themselves, still ribbons).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { COMPANION_IDS } from "../../types";
import { useT, type Key } from "../../i18n";
import type { CompanionMood } from "../character/companion";
import { CAST, HERO_CREW, MODELS, TOOLS, logoOf } from "./data";
import { Companion, pick, useEvery, useLive, useLt, useTimers } from "./kit";

const SAYS: Key[] = ["lx.hero.say1", "lx.hero.say2", "lx.hero.say3", "lx.hero.say4", "lx.hero.say5", "lx.hero.say6", "lx.hero.say7"];
const SIZE = ["is-sm is-far", "is-sm is-near", "is-mid", "is-big", "is-mid", "is-sm is-near", "is-sm is-far"];
const CHIPS: { key: Key; cls: string }[] = [
  { key: "lx.hero.chip1", cls: "is-a" }, { key: "lx.hero.chip2", cls: "is-b is-gold" }, { key: "lx.hero.chip3", cls: "is-c" }, { key: "lx.hero.chip4", cls: "is-d" },
];

/** A ribbon that scrolls slowly sideways; its copy for the loop is hidden from screen readers. */
function Ribbon({ label, items, reverse }: { label: string; items: { key: string; logo?: string }[]; reverse?: boolean }) {
  const row = (copy: boolean) => items.map((it) => (
    <li key={`${it.key}-${copy}`} aria-hidden={copy || undefined}>{it.logo && <img src={it.logo} alt="" width={18} height={18} loading="lazy" />}{it.key}</li>
  ));
  return (
    <div className="lx-mq lx-clip">
      <ul className={`lx-mq-track${reverse ? " is-rev" : ""}`} aria-label={label}>{row(false)}{row(true)}</ul>
    </div>
  );
}

export function Hero({ onSignup, onLogin, go }: { onSignup: () => void; onLogin: () => void; go: (id: string) => void }) {
  const t = useT();
  const lt = useLt();
  const ref = useRef<HTMLElement>(null);
  const live = useLive(ref);
  const timers = useTimers();
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const lock = useRef<number[]>(HERO_CREW.map(() => 0));
  const [moods, setMoods] = useState<CompanionMood[]>(() => HERO_CREW.map(() => "idle"));
  const [bubble, setBubble] = useState<{ i: number; key: Key } | null>(null);
  const lastBubble = useRef(0);

  const setMood = useCallback((i: number, m: CompanionMood) => setMoods((ms) => (ms[i] === m ? ms : ms.map((x, j) => (j === i ? m : x)))), []);
  const react = useCallback((i: number, m: CompanionMood) => {
    const now = performance.now();
    lock.current[i] = now + 2200;
    setMood(i, m);
    if (window.innerWidth >= 600 || now - lastBubble.current > 2000) {
      lastBubble.current = now;
      setBubble({ i, key: pick(SAYS) });
      timers.later(() => setBubble((b) => (b && b.i === i ? null : b)), 1800);
    }
    timers.later(() => { if (lock.current[i] <= performance.now() + 50) { lock.current[i] = 0; setMood(i, "idle"); } }, 2200);
  }, [setMood, timers]);
  const shown = () => HERO_CREW.map((_, i) => i).filter((i) => els.current[i]?.offsetParent && lock.current[i] < performance.now());

  // Hello on arrival: a wave that runs down the row, once.
  const greeted = useRef(false);
  useEffect(() => {
    if (!live || greeted.current) return;
    greeted.current = true;
    timers.later(() => shown().forEach((i, k) => timers.later(() => react(i, "wave"), k * 260)), 900);
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  // Now and then one of them waves, laughs or looks around.
  useEvery(live, 3200, () => { const vis = shown(); if (vis.length) react(pick(vis), pick(["wave", "joy", "love", "look_left", "look_right"] as CompanionMood[])); });
  // Their eyes follow the pointer (a few times a second, not every move).
  useEffect(() => {
    if (!live) return;
    let last = 0;
    const move = (e: PointerEvent) => {
      const now = performance.now();
      if (now - last < 350) return;
      last = now;
      els.current.forEach((el, i) => {
        if (!el || lock.current[i] > now) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        setMood(i, Math.abs(dx) < r.width * 0.7 ? "idle" : dx < 0 ? "look_left" : "look_right");
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [live, setMood]);

  return (
    <section ref={ref} className="lx-hero" aria-labelledby="lx-h1">
      <div className="lx-aura lx-clip" aria-hidden="true"><i /><i /><i /></div>
      <div className="lx-dots" aria-hidden="true" />
      {CHIPS.map((c) => <span key={c.key} className={`lx-chipf ${c.cls}`} aria-hidden="true">{t(c.key)}</span>)}
      <p className="lx-badge"><em>{t("ln.badge.new")}</em>{t("lx.hero.badge", { n: COMPANION_IDS.length })}</p>
      <h1 id="lx-h1" className="lx-h1"><span>{t("lx.hero.h1a")}</span> <span className="lx-g">{t("lx.hero.h1b")}</span></h1>
      <p className="lx-lead is-hero">{lt("lx.hero.lead")}</p>
      <div className="lx-ctas">
        <a className="lx-btn" href="#download" onClick={(e) => { e.preventDefault(); go("download"); }}><span aria-hidden="true">⬇</span>{t("lx.hero.dl")}</a>
        <a className="lx-btn is-o" href="#app" onClick={(e) => { e.preventDefault(); go("app"); }}>{t("lx.hero.see")}</a>
      </div>
      <p className="lx-plat">{t("lx.hero.plat")}</p>
      <p className="lx-note"><button type="button" className="lx-link" onClick={onSignup}>{t("lp.signUpFree")}</button> · {t("lp.hero.haveAccount")} <button type="button" className="lx-link" onClick={onLogin}>{t("lp.signIn")}</button></p>
      <div className="lx-crew" aria-hidden="true">
        <div className="lx-floor" />
        {HERO_CREW.map((k, i) => (
          <div key={k} ref={(el) => { els.current[i] = el; }} className={`lx-cb ${SIZE[i]}`} onPointerEnter={() => react(i, "wave")} onClick={() => react(i, pick(["joy", "love", "wave"] as CompanionMood[]))}>
            <Companion id={CAST[k].id} mood={moods[i]} size={i === 3 ? 250 : 190} />
            <span className={`lx-bub${bubble?.i === i ? " is-on" : ""}`}>{bubble?.i === i ? t(bubble.key) : ""}</span>
          </div>
        ))}
      </div>
      <div className="lx-logos">
        <p>{t("lx.hero.tools")}</p>
        <Ribbon label={t("lx.hero.tools")} items={TOOLS.map((k) => ({ key: k }))} />
        <p>{t("lx.hero.models")}</p>
        <Ribbon label={t("lx.hero.models")} items={MODELS.map((m) => ({ key: m.name, logo: logoOf(m) }))} reverse />
      </div>
    </section>
  );
}
