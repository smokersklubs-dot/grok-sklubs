import { useEffect, useId, useState, type ReactNode } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { agentCapabilities, nightFor, sectionPatch, type AgentCapability, type EditableSection } from "../lib/agentProfile";
import { useCapabilities } from "../lib/capabilities";
import { sortMissions } from "../lib/missionView";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { openConversationTarget } from "../lib/workRoute";
import { useStore } from "../store";
import type { Autonomy, Bot, BotChannels, Character as CharacterLook, ModelOption } from "../types";
import { companionFor, DEFAULT_CHARACTER, TOOL_GROUPS } from "../types";
import { BotStyleField } from "./BotStyle";
import { BrainPicker, SubscriptionBadge } from "./Brain";
import { CapabilityStateChip } from "./Capability";
import { CharacterEditor } from "./CharacterEditor";
import { CompanionPicker, withCompanion } from "./CompanionPicker";
import { CreationCard } from "./CreationsView";
import { Icon, type IconName } from "./Icon";
import { inboxTitle, useInbox } from "./InboxView";
import { MissionCard } from "./MissionsView";
import { ModelHealthLine } from "./ModelHealth";
import { BotFallbacks } from "./Reliability";
import { BotSpendField } from "./SpendSkillsFiles";
import { BotCapsField } from "./UsageCaps";
import { BotVoicePicker } from "./VoicePicker";
import { ErrorBoundary } from "./ErrorBoundary";
import { ErrorNote, Loading, useTick } from "./ui";

/** The sections of an agent's profile (AgentProfile.tsx); each saves only its own fields (lib/agentProfile.ts). */
export type NightState = { enabled: boolean; heavy: boolean; botIds: string[]; start: string; end: string } | null | "failed";

function Section({ id, icon, title, children, actions }: { id: string; icon: IconName; title: string; children: ReactNode; actions?: ReactNode }) {
  // A part that fails to draw (an editor reused from the settings) never takes the whole profile with it.
  return (
    <section className="home-section agent-section" id={`agent-${id}`} aria-labelledby={`agent-${id}-h`}>
      <header className="home-section-head">
        <h2 id={`agent-${id}-h`} tabIndex={-1}><Icon name={icon} size={17} />{title}</h2>
        {actions}
      </header>
      <ErrorBoundary area={`agent-${id}`} compact>{children}</ErrorBoundary>
    </section>
  );
}

/** One section's save: only its fields go to PATCH /bots/:id (a model change never carries a name or a look). */
function useSectionSave(bot: Bot, section: EditableSection) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (draft: Partial<Bot>) => {
    const patch = sectionPatch(section, draft, bot);
    if (!Object.keys(patch).length) return true;
    setBusy(true); setError(null);
    try {
      const r = await api<{ bot: Bot }>("PATCH", `/bots/${enc(bot.id)}`, patch);
      useStore.getState().upsertBot(r.bot);
      useStore.getState().showToast(t("common.saved"));
      return true;
    } catch (e) { setError(errText(e)); return false; } finally { setBusy(false); }
  };
  return { busy, error, setError, save };
}

// ── Identité ─────────────────────────────────────────────────────────────────────────────────────────────────────────
type IdentityDraft = { name: string; label: string; description: string; instructions: string; shape: Bot["shape"]; color: Bot["color"]; character: CharacterLook };
const identityDraft = (b: Bot): IdentityDraft => ({ name: b.name, label: b.label, description: b.description, instructions: b.instructions, shape: b.shape, color: b.color, character: { ...DEFAULT_CHARACTER, ...(b.character ?? {}) } });

export function AgentIdentity({ bot }: { bot: Bot }) {
  const t = useT();
  const uid = useId();
  const owned = !bot.access;
  const [draft, setDraft] = useState<IdentityDraft>(() => identityDraft(bot));
  const [lookOpen, setLookOpen] = useState(false);
  const s = useSectionSave(bot, "identity");
  useEffect(() => { setDraft(identityDraft(bot)); }, [bot.id, bot.name, bot.label, bot.description, bot.instructions, bot.shape, bot.color, bot.character]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Object.keys(sectionPatch("identity", draft, bot)).length > 0;
  const set = <K extends keyof IdentityDraft>(k: K, v: IdentityDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const companion = draft.character.type === "companion";
  if (!owned) return (
    <Section id="identity" icon="user" title={t("agentp.section.identity")}>
      <dl className="work-facts">
        <div><dt>{t("common.name")}</dt><dd>{bot.name}</dd></div>
        <div><dt>{t("agentp.role")}</dt><dd>{bot.label || t("mission.none")}</dd></div>
        {bot.description && <div><dt>{t("bot.about")}</dt><dd>{bot.description}</dd></div>}
      </dl>
    </Section>
  );
  return (
    <Section id="identity" icon="user" title={t("agentp.section.identity")}>
      <p className="muted small">{t("agentp.identityHint")}</p>
      <div className="agent-look">
        <span className="field-label">{t("look.heading")}</span>
        {companion
          ? <CompanionPicker value={companionFor({ shape: draft.shape, color: draft.color, character: draft.character })} onChange={(id) => set("character", withCompanion(draft.character, id))} size={40} />
          : (
            <>
              <button type="button" className="btn btn-small" aria-expanded={lookOpen} onClick={() => setLookOpen((v) => !v)}>{t(lookOpen ? "bot.hideLook" : "bot.changeLook")}</button>
              {lookOpen && <CharacterEditor name={draft.name || bot.name} shape={draft.shape} color={draft.color} character={draft.character} onShape={(v) => set("shape", v)} onColor={(v) => set("color", v)} onCharacter={(v) => set("character", v)} />}
            </>
          )}
      </div>
      <div className="agent-fields">
        <div className="field">
          <label className="field-label" htmlFor={`${uid}n`}>{t("common.name")}</label>
          <input id={`${uid}n`} className="input" value={draft.name} maxLength={60} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}l`}>{t("agentp.role")}</label>
          <input id={`${uid}l`} className="input" value={draft.label} maxLength={60} placeholder={t("bot.labelPlaceholder")} onChange={(e) => set("label", e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}d`}>{t("bot.about")}</label>
        <textarea id={`${uid}d`} className="input" rows={2} value={draft.description} maxLength={500} onChange={(e) => set("description", e.target.value)} />
      </div>
      {bot.kind === "agent" && (
        <div className="field">
          <label className="field-label" htmlFor={`${uid}i`}>{t("agentp.personality")}</label>
          <textarea id={`${uid}i`} className="input" rows={4} value={draft.instructions} maxLength={8000} placeholder={t("bot.instructionsPlaceholder")} onChange={(e) => set("instructions", e.target.value)} />
          <p className="field-hint">{t("bot.instructionsHint")}</p>
        </div>
      )}
      <ErrorNote onDismiss={() => s.setError(null)}>{s.error}</ErrorNote>
      <div className="agent-save">
        {dirty && <span className="muted small" role="status">{t("bot.unsaved")}</span>}
        <button type="button" className="btn btn-ghost btn-small" disabled={!dirty || s.busy} onClick={() => setDraft(identityDraft(bot))}>{t("bot.discard")}</button>
        <button type="button" className="btn btn-primary btn-small" disabled={!dirty || !draft.name.trim() || s.busy} onClick={() => void s.save(draft)}>{t(s.busy ? "common.saving" : "agentp.saveIdentity")}</button>
      </div>
      <BotStyleField bot={bot} />
    </Section>
  );
}

// ── Voix ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function AgentVoice({ bot }: { bot: Bot }) {
  const t = useT();
  return (
    <Section id="voice" icon="volume" title={t("agentp.section.voice")}>
      {bot.access ? <p className="muted">{t("agentp.sharedReadOnly")}</p> : <BotVoicePicker bot={bot} />}
    </Section>
  );
}

// ── Cerveau ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function AgentBrain({ bot }: { bot: Bot }) {
  const t = useT();
  const owned = !bot.access;
  const [models, setModels] = useState<{ models: ModelOption[]; defaultRef: string; defaultLabel?: string } | null>(null);
  const [model, setModel] = useState(bot.model);
  const s = useSectionSave(bot, "brain");
  useEffect(() => { setModel(bot.model); }, [bot.model]);
  useEffect(() => {
    if (!owned) return;
    let live = true;
    api<{ models: ModelOption[]; defaultRef: string; defaultLabel?: string }>("GET", `/models?bot=${enc(bot.id)}`).then((r) => { if (live) setModels(r); }, () => undefined);
    return () => { live = false; };
  }, [bot.id, owned]);
  const shown = bot.model || models?.defaultRef || "";
  return (
    <Section id="brain" icon="brain" title={t("agentp.section.brain")}>
      <p className="agent-brain-now">
        <span className="muted">{t("agentp.modelNow")}</span> <strong className="agent-model">{bot.model || models?.defaultLabel || t("agentp.modelDefault")}</strong>
        {shown && <SubscriptionBadge model={shown} />}
      </p>
      <p className="dest-note"><Icon name="info" size={14} />{t("agentp.brainIdentity", { name: bot.name })}</p>
      {owned ? (
        <>
          <BrainPicker bot={bot} value={model} onChange={setModel} models={models} />
          <ErrorNote onDismiss={() => s.setError(null)}>{s.error}</ErrorNote>
          {model !== bot.model && (
            <div className="agent-save">
              <button type="button" className="btn btn-ghost btn-small" disabled={s.busy} onClick={() => setModel(bot.model)}>{t("bot.discard")}</button>
              <button type="button" className="btn btn-primary btn-small" disabled={s.busy} onClick={() => void s.save({ model })}>{t(s.busy ? "common.saving" : "agentp.saveModel")}</button>
            </div>
          )}
          <ModelHealthLine key={bot.model} botId={bot.id} model={bot.model} fresh={false} />
          <BotFallbacks botId={bot.id} value={bot.fallbackModels ?? null} ownModel={model || models?.defaultRef || ""} />
        </>
      ) : <p className="muted">{t("agentp.sharedReadOnly")}</p>}
    </Section>
  );
}

// ── Capacités ────────────────────────────────────────────────────────────────────────────────────────────────────────
const CAP_ICON: Record<AgentCapability["id"], IconName> = { computer: "monitor", tools: "wrench", telephony: "phone", channels: "chat" };

export function AgentCapabilities({ bot }: { bot: Bot }) {
  const t = useT();
  const caps = useCapabilities();
  const owned = !bot.access;
  const [tel, setTel] = useState<{ connected: boolean; numbers: { botId: string | null; number: string }[] } | null | "failed" | "forbidden">(null);
  const [channels, setChannels] = useState<BotChannels | null>(null);
  useEffect(() => {
    if (!owned) return;
    let live = true;
    api<{ twilio: { connected: boolean }; numbers: { botId: string | null; number: string }[] }>("GET", "/telephony").then(
      (r) => { if (live) setTel({ connected: !!r.twilio?.connected, numbers: Array.isArray(r.numbers) ? r.numbers : [] }); },
      (e: unknown) => { if (live) setTel((e as { status?: number })?.status === 403 ? "forbidden" : "failed"); },
    );
    api<BotChannels>("GET", `/bots/${enc(bot.id)}/channels`).then((r) => { if (live) setChannels(r); }, () => undefined);
    return () => { live = false; };
  }, [bot.id, owned]);
  if (!owned) return <Section id="capabilities" icon="bolt" title={t("agentp.section.capabilities")}><p className="muted">{t("agentp.sharedReadOnly")}</p></Section>;
  const others = channels ? Number(channels.slack?.connected) + Number(channels.discord?.connected) + Number(channels.imap?.connected) : 0;
  const rows = agentCapabilities(bot, { computer: caps.byId("computer")?.state ?? null, toolGroups: TOOL_GROUPS.length, telephony: tel, channels: { telegram: bot.telegram, others } });
  const act = (c: AgentCapability) => {
    const s = useStore.getState();
    if (!c.action) return;
    if (c.action.kind === "settings") s.openBotSettings(bot.id, c.action.tab);
    else s.openAppSettings(c.action.section);
  };
  return (
    <Section id="capabilities" icon="bolt" title={t("agentp.section.capabilities")}>
      <ul className="cap-list">
        {rows.map((c) => (
          <li key={c.id} className={`cap-row is-${c.state}`}>
            <span className="cap-row-icon" aria-hidden="true"><Icon name={CAP_ICON[c.id]} size={18} /></span>
            <span className="cap-row-text">
              <span className="cap-row-title"><span className="cap-row-name">{t(`agentp.cap.${c.id}` as Key)}</span><CapabilityStateChip state={c.state} /></span>
              <span className="cap-row-reason">{t(c.reason as Key, c.params)}</span>
            </span>
            {c.action && <button type="button" className="btn btn-small btn-ghost" onClick={() => act(c)}>{t(c.state === "available" ? "agentp.manage" : "agentp.setUp")}<span className="sr-only"> — {t(`agentp.cap.${c.id}` as Key)}</span></button>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ── Limites ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const AUTONOMY: Autonomy[] = ["careful", "balanced", "trusted", "auto"];

export function AgentLimits({ bot, night }: { bot: Bot; night: NightState }) {
  const t = useT();
  const uid = useId();
  const owned = !bot.access;
  const s = useSectionSave(bot, "limits");
  if (!owned) return <Section id="limits" icon="shield" title={t("agentp.section.limits")}><p className="muted">{t("agentp.sharedReadOnly")}</p></Section>;
  const n = night === "failed" ? null : nightFor(bot.id, night);
  return (
    <Section id="limits" icon="shield" title={t("agentp.section.limits")}>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}a`}>{t("bot.autonomy")}</label>
        <select id={`${uid}a`} className="input" value={bot.autonomy} disabled={s.busy} onChange={(e) => void s.save({ autonomy: e.target.value as Autonomy })}>
          {AUTONOMY.map((a) => <option key={a} value={a}>{t(`autonomy.${a}.title` as Key)}</option>)}
        </select>
        <p className="field-hint">{t(`autonomy.${bot.autonomy}.text` as Key)}</p>
      </div>
      <ErrorNote onDismiss={() => s.setError(null)}>{s.error}</ErrorNote>
      <BotSpendField bot={bot} />
      <BotCapsField botId={bot.id} />
      <div className="action-row">
        <div>
          <p className="action-title">{t("agentp.night")}</p>
          <p className="muted small">
            {night === null ? t("common.loading") : night === "failed" ? t("agentp.cap.unknown") : !n?.on ? t("agentp.nightOff") : n.heavy ? t("agentp.nightHeavy", { window: n.window }) : t("agentp.nightOther", { window: n.window })}
          </p>
        </div>
        <button type="button" className="btn btn-small" onClick={() => useStore.getState().openAppSettings("checkins")}>{t("agentp.nightOpen")}</button>
      </div>
    </Section>
  );
}

// ── Activité ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export function AgentActivity({ bot }: { bot: Bot }) {
  const t = useT();
  const now = useTick(60_000);
  const missions = useMissionList({ botId: bot.id });
  const creations = useCreationList({ botId: bot.id, limit: 6 });
  const inbox = useInbox();
  const decisions = (inbox.items ?? []).filter((i) => i.botId === bot.id).slice(0, 5);
  const mine = sortMissions(missions.data ?? []).slice(0, 5);
  const generation = useStore((s) => s.threads[bot.id]?.generation ?? s.bots[bot.id]?.generation ?? 1);
  return (
    <Section id="activity" icon="chart" title={t("agentp.section.activity")}>
      <h3 className="agent-sub">{t("agentp.missions")}</h3>
      {missions.error ? <ErrorNote>{missions.error}</ErrorNote> : !missions.data ? <Loading /> : mine.length ? (
        <ul className="work-list is-compact">{mine.map((m) => <li key={m.id}><MissionCard m={m} now={now} compact /></li>)}</ul>
      ) : <p className="muted small">{t("agentp.noMissions", { name: bot.name })}</p>}
      <h3 className="agent-sub">{t("agentp.creations")}</h3>
      {creations.error ? <ErrorNote>{creations.error}</ErrorNote> : !creations.data ? <Loading /> : creations.data.length ? (
        <ul className="creation-grid is-compact">{creations.data.slice(0, 6).map((c) => <li key={c.id}><CreationCard c={c} now={now} /></li>)}</ul>
      ) : <p className="muted small">{t("agentp.noCreations")}</p>}
      <h3 className="agent-sub">{t("agentp.decisions")}</h3>
      {inbox.error && !inbox.items ? <ErrorNote>{inbox.error}</ErrorNote> : !inbox.items ? <Loading /> : decisions.length ? (
        <ul className="agent-decisions">
          {decisions.map((d) => (
            <li key={`${d.seq}-${d.thread}`}>
              <button type="button" className="agent-decision" onClick={() => openConversationTarget({ botId: bot.id, generation, thread: d.thread, seq: d.seq })}>
                <Icon name={d.kind === "approval" ? "hand" : d.kind === "question" ? "help" : "bell"} size={15} />
                <span className="truncate">{inboxTitle(d.card) || t(`agentp.decision.${d.kind}` as Key)}</span>
                <span className="status-chip is-warn"><Icon name="hand" size={13} />{t("mission.status.decision")}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">{t("agentp.noDecisions")}</p>}
    </Section>
  );
}

// ── Mémoire ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function AgentMemory({ bot }: { bot: Bot }) {
  const t = useT();
  const s = useStore.getState();
  return (
    <Section id="memory" icon="book" title={t("agentp.section.memory")}>
      <p className="muted small">{t("agentp.memoryHint", { name: bot.name })}</p>
      <div className="row-gap">
        {!bot.access && <button type="button" className="btn btn-small" onClick={() => s.openBotSettings(bot.id, "memories")}><Icon name="brain" size={14} />{t("agentp.memoryOpen", { name: bot.name })}</button>}
        <button type="button" className="btn btn-small btn-ghost" onClick={() => s.openAppSettings("memory")}><Icon name="users" size={14} />{t("agentp.memoryTeam")}</button>
      </div>
    </Section>
  );
}
