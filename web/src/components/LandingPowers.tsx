/**
 * « Ce qu'ils savent faire » on the landing page (Landing.tsx), right after the film: six crisp mini-screens drawn in
 * code with the visitor's future team (Character.tsx through LandingVisuals.tsx), at a size where every word is read —
 * the bento of real screenshots further down stays, this section is the quick, catchy version of it.
 * Every scene is an example and says so (« Exemple »); none carries a number, a logo or a name that is not ours.
 * The scenes are decorative (aria-hidden): each tile's title and sentence say what it shows. Motion is CSS only and stops
 * under prefers-reduced-motion (base.css).
 */
import { useT, type Key } from "../i18n";
import { Icon, type IconName } from "./Icon";
import { AskCard, Bot, CallCard, ComputerScene, type DeskBot } from "./LandingVisuals";
import { SectionHead } from "./PublicChrome";
import "../styles/landingpowers.css";

/** « Il construit pendant que tu parles »: the owner's request, the bot's answer, the page it made (sample figures). */
function BuildScene({ b }: { b: DeskBot }) {
  const t = useT();
  return (
    <div className="lpw-scene lpw-build" aria-hidden="true">
      <span className="lpw-tag">{t("lp.example")}</span>
      <p className="lpw-bubble is-me">{t("ln.pw.build.ask")}</p>
      <div className="lpw-reply">
        <Bot b={b} size={34} state="happy" />
        <p className="lpw-bubble">{t("ln.pw.build.reply")}</p>
      </div>
      <div className="lpw-page">
        <div className="lpw-page-bar"><span className="lp-dots"><i /><i /><i /></span><b>{t("ln.pw.build.page")}</b></div>
        <div className="lpw-bars">{[38, 62, 48, 80, 66, 92, 74].map((h, i) => <i key={i} style={{ "--h": `${h}%`, "--i": i } as React.CSSProperties} />)}</div>
      </div>
    </div>
  );
}

/** « Des routines »: one weekly job, the days it runs, the next run lit. */
function RoutineScene({ b }: { b: DeskBot }) {
  const t = useT();
  const days = t("ln.pw.routine.days").split(",");
  return (
    <div className="lpw-scene lpw-routine" aria-hidden="true">
      <div className="lpw-routine-head">
        <Bot b={b} size={34} state="working" />
        <div><b>{t("ln.pw.routine.job")}</b><span>{t("ln.pw.routine.when")}</span></div>
        <span className="lpw-switch" />
      </div>
      <div className="lpw-days">
        {days.map((d, i) => <span key={`${d}-${i}`} className={i === 0 ? "is-next" : i % 2 === 0 ? "is-on" : ""}>{d}</span>)}
      </div>
    </div>
  );
}

/** « Ils se passent le travail »: the lead hands the task to two teammates, each one moves on its part. */
function HandoffScene({ team }: { team: DeskBot[] }) {
  const t = useT();
  const [lead, a, b] = [team[0], team[1] ?? team[0], team[2] ?? team[0]];
  return (
    <div className="lpw-scene lpw-hand" aria-hidden="true">
      <div className="lpw-hand-lead"><Bot b={lead} size={44} state="thinking" /><b>{lead.name}</b></div>
      <svg className="lpw-hand-lines" viewBox="0 0 100 60" preserveAspectRatio="none"><path d="M50 4 C50 30 18 26 18 56" /><path d="M50 4 C50 30 82 26 82 56" /></svg>
      <div className="lpw-hand-team">
        {[a, b].map((m, i) => (
          <div key={`${m.name}-${i}`} className="lpw-hand-mate">
            <Bot b={m} size={36} state="working" />
            <span><b>{m.name}</b><i className="lpw-progress" style={{ "--d": `${i * 1.2}s` } as React.CSSProperties} /></span>
          </div>
        ))}
      </div>
      <span className="lpw-tag">{t("lp.example")}</span>
    </div>
  );
}

const TILES: { id: string; icon: IconName; title: Key; text: Key; span?: string }[] = [
  // Three wide tiles on a three-column grid: wide + narrow, narrow + wide, wide + narrow — no tile left alone.
  { id: "build", icon: "chat", title: "ln.pw.build.t", text: "ln.pw.build", span: "is-wide" },
  { id: "pc", icon: "monitor", title: "ln.pw.pc.t", text: "ln.pw.pc" },
  { id: "call", icon: "phone", title: "ln.pw.call.t", text: "ln.pw.call" },
  { id: "hand", icon: "users", title: "ln.pw.hand.t", text: "ln.pw.hand", span: "is-wide" },
  { id: "ask", icon: "hand", title: "ln.pw.ask.t", text: "ln.pw.ask", span: "is-wide" },
  { id: "routine", icon: "clock", title: "ln.pw.routine.t", text: "ln.pw.routine" },
];

export function LandingPowers({ team, personal }: { team: DeskBot[]; personal: boolean }) {
  const t = useT();
  const at = (i: number) => team[i % team.length];
  const scene = (id: string) => {
    switch (id) {
      case "build": return <BuildScene b={at(1)} />;
      case "pc": return <ComputerScene b={at(2)} />;
      case "hand": return <HandoffScene team={team} />;
      case "call": return <div className="lpw-scene lpw-center" aria-hidden="true"><CallCard b={at(3)} /></div>;
      case "routine": return <RoutineScene b={at(0)} />;
      default: return <div className="lpw-scene lpw-center" aria-hidden="true"><AskCard name={at(0).name} /></div>;
    }
  };
  return (
    <section id="powers" className="ln-section lpw" aria-labelledby="powers-title">
      <div className="pub-in">
        <SectionHead id="powers-title" kicker={t("ln.pw.kicker")} title={t("ln.pw.title")} sub={t("ln.pw.sub")} />
        <div className="lpw-grid">
          {TILES.map((x, i) => (
            <article key={x.id} className={`lpw-tile ln-reveal is-${x.id} ${x.span ?? ""}`} style={{ "--d": i % 3 } as React.CSSProperties}>
              <div className="lpw-art ui-light">{scene(x.id)}</div>
              <div className="lpw-copy">
                <h3><span className="lpw-icon" aria-hidden="true"><Icon name={x.icon} size={15} /></span>{t(x.id === "pc" && !personal ? "agents.computer" : x.title)}</h3>
                <p>{t(x.text)}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
