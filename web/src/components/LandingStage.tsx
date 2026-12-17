/**
 * The landing page's moving parts (Landing.tsx): the hero's stage — the team standing on the film's frame, each bot
 * changing state every few seconds — the band of what the bots can do, and the short line of real facts.
 * Decoration only: the cast is hidden from screen readers (the film and the page's text say the same), the band's
 * words are read once (its copy for the loop is hidden). Under prefers-reduced-motion nothing cycles or scrolls.
 */
import { useEffect, useState } from "react";
import { useT, type Key } from "../i18n";
import type { CharacterState } from "./Character";
import { Icon, type IconName } from "./Icon";
import { LandingFilm } from "./LandingFilm";
import { Bot, type DeskBot } from "./LandingVisuals";
import { reducedMotion } from "./PublicChrome";

const STATE_KEY: Partial<Record<CharacterState, Key>> = { idle: "lp.state.idle", thinking: "lp.state.thinking", working: "lp.state.working", happy: "lp.state.happy", waiting: "lp.state.waiting", speaking: "lp.state.speaking", listening: "ln.state.listening" };
/** Each actor walks through these states, out of step with its neighbours. */
const CYCLE: CharacterState[] = ["working", "thinking", "happy", "speaking", "working", "listening"];
const SIZES = [74, 88, 104, 88, 74];

/** A tick every few seconds (none under reduced motion). */
function useTick(ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    const id = window.setInterval(() => setTick((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return tick;
}

/** The hero's stage: five bots on the frame of the film, with what each one is doing right now (an example). */
export function HeroStage({ team }: { team: DeskBot[] }) {
  const t = useT();
  const tick = useTick(2800);
  const cast = Array.from({ length: 5 }, (_, i) => team[i % Math.max(1, team.length)]);
  return (
    <div className="ln-stage">
      <div className="ln-cast" aria-hidden="true">
        {cast.map((b, i) => {
          const state = reducedMotion() ? (["working", "thinking", "happy", "speaking", "listening"] as CharacterState[])[i] : CYCLE[(tick + i * 2) % CYCLE.length];
          return (
            <div key={`${b.name}-${i}`} className={`ln-actor is-${i}`} style={{ "--i": i } as React.CSSProperties}>
              <span key={state} className={`ln-status is-${state}`}><i />{t(STATE_KEY[state] ?? "lp.state.idle")}</span>
              <Bot b={b} size={SIZES[i]} state={state} />
            </div>
          );
        })}
      </div>
      <div className="ln-stage-frame">
        <LandingFilm />
      </div>
    </div>
  );
}

const MARQUEE: { icon: IconName; key: Key }[] = [
  { icon: "monitor", key: "ln.cap.pcT" }, { icon: "globe", key: "ln.cap.webT" }, { icon: "file", key: "ln.cap.buildT" },
  { icon: "phone", key: "ln.cap.callT" }, { icon: "record", key: "ln.mq.video" }, { icon: "calendar", key: "ln.mq.meet" },
  { icon: "clock", key: "ln.cap.routineT" }, { icon: "brain", key: "ln.cap.memoryT" },
];

/** The band of what the bots can do, scrolling slowly sideways (still and wrapped under reduced motion). */
export function Marquee({ personal }: { personal: boolean }) {
  const t = useT();
  const items = (hidden: boolean) => MARQUEE.map((m) => (
    <li key={`${m.key}-${hidden}`} aria-hidden={hidden || undefined} className={hidden ? "is-copy" : undefined}><Icon name={m.icon} size={17} />{t(!personal && m.key === "ln.cap.pcT" ? "agents.computer" : m.key)}</li>
  ));
  return (
    <div className="ln-mq">
      <ul className="ln-mq-track" aria-label={t("ln.mq.label")}>
        {items(false)}
        {items(true)}
      </ul>
    </div>
  );
}

const FACTS: [Key, Key][] = [["ln.facts.free.v", "ln.facts.free"], ["ln.facts.langs.v", "ln.facts.langs"], ["ln.facts.devices.v", "ln.facts.devices"], ["ln.facts.open.v", "ln.facts.open"]];

/** True facts, no invented numbers. */
export function Facts({ canStartFree }: { canStartFree: boolean }) {
  const t = useT();
  return (
    <ul className="ln-facts ln-reveal" aria-label={t("ln.facts.label")}>
      {FACTS.filter(([v]) => v !== "ln.facts.free.v" || canStartFree).map(([v, text]) => <li key={v}><b>{t(v)}</b><span>{t(text)}</span></li>)}
    </ul>
  );
}
