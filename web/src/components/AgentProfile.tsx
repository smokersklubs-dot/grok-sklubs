import { useEffect, useState } from "react";
import { api } from "../api";
import { useT, type Key } from "../i18n";
import { OPERATIONAL, operationalState, PROFILE_SECTIONS } from "../lib/agentProfile";
import { openAgent, useWorkRoute } from "../lib/workRoute";
import { useStore } from "../store";
import { AgentActivity, AgentBrain, AgentCapabilities, AgentIdentity, AgentLimits, AgentMemory, AgentVoice, type NightState } from "./AgentProfileSections";
import { lazy, Suspense } from "react";
import { ErrorBoundary } from "./ErrorBoundary";
import { BotAvatar } from "./Avatar";
import { StatusChip } from "./Capability";
import { nowLine, useCommand } from "./commandShared";
import { Icon } from "./Icon";
import { Empty, IconButton, Loading, useTick } from "./ui";
import "./AgentProfile.css";
const Evolution = lazy(() => import("./CompanionEvolution").then(m=>({default:m.CompanionEvolution})));

function focusSection(section: string) {
  document.getElementById(`agent-${section}`)?.scrollIntoView({ block: "start" });
  document.getElementById(`agent-${section}-h`)?.focus({ preventScroll: true });
}

/**
 * An agent's profile (refonte lot C, `?view=agents&agent=<id>`): the big companion is shown here only (small marks
 * everywhere else), then the concerns kept apart as the brief asks — Identité (name, companion, role, personality and
 * tone), Voix, Cerveau (model, backups, the subscription in use: changing the model never changes the identity),
 * Capacités (computer, tools, telephone number, channels, each with its state and the action that fixes it), Limites
 * (autonomy, budget, caps, night shift), Activité (the operational state in a word and an icon — not the companion's
 * mood —, its missions, créations and decisions), Mémoire. Every advanced setting stays in « Réglages avancés »
 * (BotSettings.tsx). A bot shared with the person is shown read-only.
 */
export function AgentProfile({ id }: { id: string }) {
  const t = useT();
  const bot = useStore((s) => s.bots[id]);
  const loaded = useStore((s) => s.boot === "ready");
  const live = useStore((s) => s.live[id]);
  const { view } = useCommand();
  const now = useTick(15_000);
  const night = useNight(!!bot && !bot.access && bot.kind === "agent");
  const card = view?.cards.find((c) => c.botId === id) ?? null;
  const back = () => openAgent(null);
  const [initialSection] = useState(() => useWorkRoute.getState().agentFocus);
  const ready = !!bot;
  useEffect(() => {
    if (initialSection && ready) {
      useWorkRoute.setState({ agentFocus: undefined });
      focusSection(initialSection);
    } else document.getElementById("agent-title")?.focus({ preventScroll: true });
  }, [id, initialSection, ready]);
  if (!bot) {
    return (
      <section className="main dest-page agent-profile" aria-labelledby="agent-title">
        <header className="work-page-head">
          <IconButton icon="arrowLeft" label={t("agentp.back")} className="work-back" onClick={back} />
          <div className="work-page-title"><h1 id="agent-title" tabIndex={-1}>{t("dest.agents")}</h1></div>
        </header>
        <div className="dest-body">{loaded ? <Empty icon="users" title={t("agentp.goneTitle")}>{t("agentp.goneText")}</Empty> : <Loading label={t("agents.loading")} />}</div>
      </section>
    );
  }
  const owned = !bot.access;
  const state = operationalState({ cardState: card?.state ?? null, pause: bot.pause, live });
  const op = OPERATIONAL[state];
  const line = card ? nowLine(card, now, t) : null;
  const { selectBot, openBotSettings } = useStore.getState();
  // From a conversation, show Activity first. Loading the editor and capabilities above
  // the target would otherwise push it off screen on WebKit after the initial jump.
  const order = initialSection ? [initialSection, ...PROFILE_SECTIONS.filter(s => s !== initialSection)] : PROFILE_SECTIONS;
  const sections = order.filter((s) => s === "evolution" ? owned && bot.kind === "agent" : bot.kind === "agent" || s === "identity" || s === "activity");
  const activity = <AgentActivity bot={bot} />;
  return (
    <section className="main dest-page agent-profile" aria-labelledby="agent-title" data-agent={bot.id}>
      <header className="agent-hero">
        <IconButton icon="arrowLeft" label={t("agentp.back")} className="work-back" onClick={back} />
        <div className="agent-hero-figure"><BotAvatar bot={bot} size={96} badge interactive missionState={state} /></div>
        <div className="agent-hero-text">
          <h1 id="agent-title" tabIndex={-1}>{bot.name}</h1>
          {bot.label && <p className="agent-hero-role">{bot.label}</p>}
          <div className="agent-hero-meta">
            <StatusChip tone={op.tone} icon={op.icon}>{t(`command.state.${state}` as Key)}</StatusChip>
            {bot.access && <span className="chip">{t("agentp.shared", { owner: bot.access.ownerName ?? "" })}</span>}
          </div>
          {line && <p className="agent-hero-now"><Icon name={card?.mission ? "target" : line.icon} size={14} /><span>{card?.mission?.title ?? line.text}</span></p>}
        </div>
        <div className="agent-hero-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={() => selectBot(bot.id)}><Icon name="chat" size={15} />{t("agents.talk")}</button>
          {owned && <button type="button" className="btn btn-small" onClick={() => openBotSettings(bot.id)}><Icon name="settings" size={15} />{t("agentp.advanced")}</button>}
        </div>
      </header>
      <nav className="agent-jump" aria-label={t("agentp.sections")}>
        {sections.map((s) => (
          <a key={s} href={`#agent-${s}`} className="agent-jump-link" onClick={(e) => {
            e.preventDefault();
            focusSection(s);
          }}>{t(`agentp.section.${s}` as Key)}</a>
        ))}
      </nav>
      <div className="dest-body agent-sections">
        {initialSection && activity}
        <AgentIdentity bot={bot} />
        {bot.kind === "agent" && owned && <ErrorBoundary area="agent-evolution" compact>
          <Suspense fallback={<Loading/>}><Evolution key={bot.id} bot={bot}/></Suspense>
        </ErrorBoundary>}
        {bot.kind === "agent" && <AgentVoice bot={bot} />}
        {bot.kind === "agent" && <AgentBrain bot={bot} />}
        {bot.kind === "agent" && <AgentCapabilities bot={bot} />}
        {bot.kind === "agent" && <AgentLimits bot={bot} night={night} />}
        {!initialSection && activity}
        {bot.kind === "agent" && <AgentMemory bot={bot} />}
      </div>
    </section>
  );
}

/** The night shift settings (Réglages → Points quotidiens), read once for the Limites section. */
function useNight(owned: boolean): NightState {
  const [night, setNight] = useState<NightState>(null);
  useEffect(() => {
    if (!owned) return;
    let live = true;
    api<{ enabled: boolean; heavy: boolean; botIds: string[]; start: string; end: string }>("GET", "/night-shift").then((r) => { if (live) setNight(r); }, () => { if (live) setNight("failed"); });
    return () => { live = false; };
  }, [owned]);
  return night;
}
