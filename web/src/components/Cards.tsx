import { ProjectHandoffCardView } from "./ProjectHandoffCard";
import { useState } from "react";
import { CapCardView } from "./UsageCaps";
import { Menu, useTick } from "./ui"; import { FloorCodeField, useFloorCode } from "./SecurityLot1";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { cardDetail } from "../lib/carddetail";
import { useStore } from "../store";
import type { Card } from "../types";
import { Icon } from "./Icon";
import { NudgeCardView, TaskCardView, Uncertain } from "./RulesAndNudges";
import { BatchCardView } from "./BatchCard";
import { ApiConnectorCardView, MemoryCardView, SkillCardView, SpendCardView } from "./SpendSkillsFiles";
import { DiskCardView } from "./DiskAndTeamFolder";
import { FilesCardView, PastedSecretCardView } from "./SecretsFilesProviders";
import { GoalCardView } from "./GoalsAndJobs";
import { FailureCardView } from "./Incidents"; import { ElicitCardView } from "./ElicitCard";
import { PollCardView } from "./ChatPlus"; import { PageLossCardView } from "./PageKeep"; import { StepGuideCardView } from "./StepGuide"; import { BoardPlanCardView } from "./BoardPlan"; import { MeetingActionsCardView } from "./MeetingActions"; import { RecruitCardView } from "./RecruitCard"; import { ViewCardView } from "./ViewCard"; import { TrajectoryCardView } from "./TrajectoryCard"; import { CodeBoxCard } from "./CodeBox"; import { ClaimsCardView } from "./ValidatedFacts";
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { CardCountdown, detailWithout, DraftEditor, isRichQuestion, RichQuestion } from "./TurnCards";
import { cardFolds, cardFoldTitle } from "../lib/cleanchat"; import { useSimpleMode } from "../lib/simplemode"; import { approvalScopes, type ApprovalScope } from "../lib/approvalScopes"; import { CardKeyHint, useCardKeys } from "./CardKeys"; import { RedactionPanel } from "./ShareCheck";

type ApprovalCard = Extract<Card, { type: "approval" }>;
type QuestionCard = Extract<Card, { type: "question" }>;
type ConnectCard = Extract<Card, { type: "connect" }>;
type TakeoverCard = Extract<Card, { type: "takeover" }>;
type SecretCard = Extract<Card, { type: "secret" }>;

function LogoTile({ name }: { name: string }) {
  const letter = (Array.from(name.trim())[0] ?? "?").toUpperCase();
  return <span className="logo-tile" aria-hidden="true">{letter}</span>;
}

function Approval({ card, botId }: { card: ApprovalCard; botId: string }) {
  const t = useT();
  // Wave 6: on a bot someone shares with you, only its owner (and admins, when the owner allows it) answer.
  const access = useStore((s) => s.bots[botId]?.access);
  const canDecide = !access || access.canApprove;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const floorCode = useFloorCode(card); const [code, setCode] = useState(""); // L44 (option): the approver's two-factor code on a floor card
  const [draft, setDraft] = useState<Record<string, string>>(() => card.draft ?? {}); const edited = !!card.draft && Object.keys(draft).some((k) => draft[k] !== card.draft![k]); // L83 (TurnCards.tsx)
  const [redacted, setRedacted] = useState(false); // V1-063 (ShareCheck.tsx): the « version expurgée » chosen, attachments included
  // P1-a/P1-b (audit UX/UI 29/12/2026, validés par Bernard) : en mode épuré, la citation et les notes secondaires
  // vivent dans un « Détails » fermé par défaut ; les portées durables vivent dans le menu « Autoriser ▾ ».
  const simple = useSimpleMode((s) => s.simple);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const decide = async (decision: "allow" | "always" | "conversation" | "allbots" | "deny") => {
    setScopeOpen(false);
    setBusy(decision);
    setError(null);
    try {
      await api("POST", `/approvals/${encodeURIComponent(card.approvalId)}`, { decision, ...(floorCode && decision !== "deny" ? { code } : {}), ...((edited || (redacted && card.redaction?.files?.length)) && decision !== "deny" ? { draft: { ...draft, ...(redacted && card.redaction?.files?.length ? { attachments: "redacted" } : {}) } } : {}) });
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  /** "Relancer" under a request that expired: an ordinary message of the user's, asking for that request again. */
  const retry = async () => {
    setBusy("retry");
    setError(null);
    try {
      const keys = sendKeysFor(`${botId}/retry/${card.approvalId}`);
      await api("POST", `/bots/${botId}/messages`, { text: t("approval.retryMessage", { title: card.title }), clientKey: keys.keyFor(card.approvalId) });
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const source = card.source || card.tool;
  // Saved logins: the server sends source "Vault" and tool "vault: <item name>".
  const vault = card.source === "Vault";
  // The user's own computer (Ollobu Relais): tool "mycomputer: control|command|url: <bot>".
  const relay = card.tool.startsWith("mycomputer:");
  // The lasting scopes of this card (« pour cette conversation », « toujours », « pour tous mes bots »), under the
  // card's own security rules (lib/approvalScopes.ts) : they render in the « Autoriser ▾ » menu, never as extra rows.
  const scopes = approvalScopes({ once: card.once, guest: !!access, conversationOffered: !!card.conversation, computerControl: card.tool.startsWith("mycomputer: control: ") });
  const scopeText: Record<ApprovalScope, { label: string; desc: string; busyLabel: string }> = {
    conversation: { label: t("approval.conversationBtn"), desc: t("approval.conversationTitle"), busyLabel: t("approval.allowing") },
    always: { label: t("approval.alwaysBtn"), desc: t("approval.alwaysTitle"), busyLabel: t("common.saving") },
    allbots: { label: t("approval.allBotsBtn"), desc: t("approval.allBotsTitle"), busyLabel: t("approval.allowing") },
  };
  // P1-a : what the « Détails » fold holds in simple mode (the quote, the « asked every time » note, the parked note).
  const foldedNotes = simple && card.status === "pending" && (card.once || card.parked);
  const hasDetails = simple && (!!card.quote || foldedNotes);
  // « À valider »: Entrée allows once, Échap refuses, when the card has the focus (lib/cardKeys.ts: never what cannot be undone).
  const keysOff = busy !== null || !canDecide || card.status !== "pending";
  return (
    <div className={scopeOpen ? "card is-menu-open" : "card"} {...useCardKeys(card, { accept: () => void decide("allow"), refuse: () => void decide("deny") }, { needsCode: floorCode, disabled: keysOff, label: card.title })}>
      <div className="card-head">
        {relay ? (
          <span className="logo-tile is-relay" aria-hidden="true">
            <Icon name="monitor" size={18} />
          </span>
        ) : vault ? (
          <span className="logo-tile is-vault" role="img" aria-label={t("approval.vault")} title={t("approval.vault")}>
            <Icon name="key" size={18} />
          </span>
        ) : (
          <LogoTile name={source} />
        )}
        <div className="card-head-text">
          <p className="card-title">{card.title}</p>
          <p className="card-sub">{vault ? t("settings.section.vault") : source}{card.tool && card.tool !== source ? <span className="card-tool"> · <code>{card.tool}</code></span> : null}</p>
        </div>
      </div>
      {card.detail && !(card.draft && card.status === "pending" && canDecide && !access) && <pre className="card-detail">{cardDetail(card.detail, card.tool, t)}</pre>}
      {card.draft && card.status === "pending" && canDecide && !access && <>{detailWithout(card.detail, Object.keys(card.draft)).trim() && <pre className="card-detail">{detailWithout(card.detail, Object.keys(card.draft))}</pre>}<DraftEditor value={draft} onChange={setDraft} disabled={busy !== null} /></>}
      {card.redaction && card.status === "pending" && canDecide && <RedactionPanel offer={card.redaction} canEdit={!!card.draft && !access} using={redacted} onUse={() => { setDraft({ ...(card.draft ?? {}), ...card.redaction!.redacted }); setRedacted(true); }} onOriginal={() => { setDraft(card.draft ?? {}); setRedacted(false); }} />}
      {card.edited && card.status !== "pending" && <p className="card-note"><Icon name="edit" size={13} /> {t("draft.edited")}</p>}
      {card.status === "pending" && <CardCountdown until={card.expiresAt ?? (card.parked ? undefined : card.parksAt)} parks={!card.expiresAt} />}
      {(card.why || (card.quote && !simple)) && (
        <div className="approval-why">
          {card.quote && !simple && <p className="approval-quote"><Icon name="chat" size={13} /> <span>{t("approval.quote", { quote: card.quote })}</span></p>}
          {card.why && <p className="approval-reason"><Icon name="info" size={13} /> <span>{t("approval.why", { why: card.why })}</span></p>}
        </div>
      )}
      {card.irreversible && (
        <p className="approval-irreversible" role={card.status === "pending" ? "alert" : undefined}>
          <Icon name="alert" size={14} />
          <span><strong>{t("approval.irreversible")}</strong> {card.irreversibleReason ?? ""}</span>
        </p>
      )}
      {hasDetails && (
        <div className="approval-details">
          <button type="button" className="approval-details-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((v) => !v)}>
            <Icon name="chevronRight" size={13} className={detailsOpen ? "is-rotated" : ""} /> {t("approval.details")}
          </button>
          {detailsOpen && (
            <div className="approval-details-body">
              {card.quote && <p className="approval-quote"><Icon name="chat" size={13} /> <span>{t("approval.quote", { quote: card.quote })}</span></p>}
              {card.once && card.status === "pending" && <p className="card-note">{t(card.irreversible ? "approval.irreversibleOnce" : "approval.onceOnly")}</p>}
              {card.parked && card.status === "pending" && <p className="card-note"><Icon name="clock" size={13} /> {t("approval.parked")}</p>}
            </div>
          )}
        </div>
      )}
      {!simple && card.once && card.status === "pending" && <p className="card-note">{t(card.irreversible ? "approval.irreversibleOnce" : "approval.onceOnly")}</p>}
      {!simple && card.parked && card.status === "pending" && <p className="card-note"><Icon name="clock" size={13} /> {t("approval.parked")}</p>}
      {card.status === "pending" && !canDecide ? (
        <p className="card-note"><Icon name="users" size={13} /> {t("ws.approvalOwner", { name: access?.ownerName ?? "" })}</p>
      ) : card.status === "pending" ? (
        <>{floorCode && <FloorCodeField value={code} onChange={setCode} purpose={`floor:${card.approvalId}`} />}
          <div className="card-actions">
            <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void decide("deny")}>
              {t(busy === "deny" ? "approval.denying" : "approval.deny")}
            </button>
            <span className="spacer" />
            <button type="button" className="btn btn-accent" disabled={busy !== null} onClick={() => void decide("allow")}>
              {t(busy === "allow" ? "approval.allowing" : "approval.allow")}
            </button>
            {scopes.length > 0 && (
              <span className="menu-wrap approval-scope-wrap">
                <button type="button" className="btn approval-scope-btn" disabled={busy !== null} aria-haspopup="menu" aria-expanded={scopeOpen} aria-label={t("approval.moreWays")} title={t("approval.moreWays")} onClick={() => setScopeOpen((v) => !v)}>
                  <Icon name="chevronDown" size={15} />
                </button>
                <Menu open={scopeOpen} onClose={() => setScopeOpen(false)} align="right" side="top" label={t("approval.moreWays")}>
                  {scopes.map((scope) => (
                    <button key={scope} type="button" role="menuitem" className="menu-item approval-scope-item" disabled={busy !== null} onClick={() => void decide(scope)}>
                      {scope === "allbots" && <Icon name="users" size={15} />}
                      <span className="approval-scope-text">
                        <span className="approval-scope-label">{busy === scope ? scopeText[scope].busyLabel : scopeText[scope].label}</span>
                        <span className="approval-scope-desc">{scopeText[scope].desc}</span>
                      </span>
                    </button>
                  ))}
                </Menu>
              </span>
            )}
          </div>
          <CardKeyHint card={card} needsCode={floorCode} disabled={keysOff} />
          {error && <p className="card-error" role="alert">{error}</p>}
        </>
      ) : (
        <>
          <p className={`card-outcome is-${card.status}`}>
            <Icon name={card.status === "allowed" || card.status === "always" ? "check" : card.status === "denied" ? "close" : "clock"} size={14} />
            {t(card.status === "allowed" && card.grantedFor === "conversation" ? "approval.grantedConversation" : `approval.${card.status}`)}
            {card.outcome && (card.status === "allowed" || card.status === "always") && <span className={`approval-outcome is-${card.outcome}`}> · {t(`approval.outcome.${card.outcome}`)}</span>}
          </p>
          {card.status === "expired" && canDecide && (
            // Nothing was done and nothing waits any more: one press asks the bot to make the same request again.
            <div className="card-actions">
              <span className="spacer" />
              <button type="button" className="btn" disabled={busy !== null} onClick={() => void retry()}>{t(busy === "retry" ? "approval.retrying" : "approval.retry")}</button>
            </div>
          )}
          {error && <p className="card-error" role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

function Question({ card, botId, seq }: { card: QuestionCard; botId: string; seq: number }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = card.status === "pending";
  const run = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/bots/${botId}/cards/${seq}/${path}`, body);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const hint = t(pending ? "question.hint" : card.status === "answered" ? "question.answered" : "question.skipped");
  const keys = useCardKeys(card, { option: (i) => void run("answer", { answer: card.options[i] }), refuse: () => void run("dismiss") }, { disabled: busy, label: card.question }); // 1…9, Échap
  return (
    <div className="card" {...keys}>
      <p className="card-title">{card.question}</p>
      <p className="card-sub">{hint}</p>
      {card.options.length > 0 && (
        <div className="card-options">
          {card.options.map((opt, i) => {
            const chosen = card.status === "answered" && card.answer === opt;
            return (
              <button key={i} type="button" className={`option ${chosen ? "is-chosen" : ""}`} disabled={!pending || busy} onClick={() => void run("answer", { answer: opt })}>
                <span className="option-letter">{chosen ? <Icon name="check" size={13} /> : String.fromCharCode(65 + (i % 26))}</span>
                <span>{opt}</span>
              </button>
            );
          })}
        </div>
      )}
      {card.status === "answered" && card.answer && !card.options.includes(card.answer) && <p className="card-outcome is-allowed">{t("question.youAnswered", { answer: card.answer })}</p>}
      {pending && (
        <button type="button" className="link card-skip" disabled={busy} onClick={() => void run("dismiss")}>
          {t("question.skip")}
        </button>
      )}
      {pending && <CardKeyHint card={card} disabled={busy} />}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}

function Connect({ card, botId, seq }: { card: ConnectCard; botId: string; seq: number }) {
  const openModal = useStore((s) => s.openModal);
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skip = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/bots/${botId}/cards/${seq}/dismiss`);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <div className="card-head">
        <LogoTile name={card.name} />
        <div className="card-head-text">
          <p className="card-title">{t("connect.title", { name: card.name })}</p>
          {card.hint && <p className="card-sub">{card.hint}</p>}
        </div>
      </div>
      {card.reason && <p className="card-reason">{card.reason}</p>}
      {card.status === "pending" ? (
        <div className="card-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void skip()}>
            {t(busy ? "connect.skipping" : "connect.skip")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-accent" disabled={busy} onClick={() => openModal({ kind: "connectors", prefill: { name: card.name, botId, seq } })}>
            {t("connect.btn")}
          </button>
        </div>
      ) : (
        <p className={`card-outcome is-${card.status === "connected" ? "allowed" : "denied"}`}>
          <Icon name={card.status === "connected" ? "check" : "close"} size={14} />
          {card.status === "connected" ? t("connect.connected", { name: card.name }) : t("connect.skipped")}
        </p>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}

const minutesLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 60_000));

/** The bot needs the user on its screen (CAPTCHA, 2FA, login, payment): open it in control mode, then hand it back. */
function Takeover({ card, botId }: { card: TakeoverCard; botId: string }) {
  const t = useT();
  const bot = useStore((s) => s.bots[botId]);
  const viewing = useStore((s) => s.viewerBotId === botId);
  const now = useTick(15_000, card.status === "pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/bots/${botId}/takeover/${encodeURIComponent(card.takeoverId)}/done`);
      if (useStore.getState().viewerBotId === botId) useStore.getState().closeViewer();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const pending = card.status === "pending";
  const self = card.reason === "password"; // L91 « fais-le toi-même »: a password change the user does, the bot never sees it
  return (
    <div className={`card takeover-card ${pending ? "is-pending" : ""}`}>
      <div className="card-head">
        <span className="logo-tile is-takeover" aria-hidden="true"><Icon name="hand" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t(self ? "takeover.selfTitle" : "takeover.title", { name: bot?.name ?? "" })}</p>
          <p className="card-sub">
            <span className="chip">{t(`takeover.reason.${card.reason}`)}</span>
            {pending && <> · {t("takeover.left", { n: minutesLeft(card.expiresAt, now) })}</>}
          </p>
        </div>
      </div>
      {card.detail && <p className="card-reason">{card.detail}</p>}
      {pending ? (
        <>
          <p className="card-sub">{t(self ? "takeover.selfHint" : "takeover.hint")}</p>
          <div className="card-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => useStore.getState().openViewer(botId, { control: true })}>
              <Icon name="monitor" size={15} /> {t(viewing ? "takeover.opened" : "takeover.open")}
            </button>
            <span className="spacer" />
            <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void done()}>
              <Icon name="check" size={15} /> {t(busy ? "common.working" : self ? "takeover.selfDone" : "takeover.done")}
            </button>
          </div>
          {error && <p className="card-error" role="alert">{error}</p>}
        </>
      ) : (
        <p className={`card-outcome is-${card.status === "done" ? "allowed" : card.status === "timeout" ? "expired" : "denied"}`}>
          <Icon name={card.status === "done" ? "check" : card.status === "timeout" ? "clock" : "close"} size={14} />
          {t(self && card.status === "done" ? "takeover.selfStatusDone" : `takeover.status.${card.status}`)}
        </p>
      )}
    </div>
  );
}

/** A secret the bot asked for by name. What is typed here goes straight to the server's vault; the bot never sees it. */
function Secret({ card, botId, seq }: { card: SecretCard; botId: string; seq: number }) {
  const t = useT();
  const bot = useStore((s) => s.bots[botId]);
  const [value, setValue] = useState("");
  const [host, setHost] = useState(card.host);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState<"save" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: "save" | "skip") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "save") await api("POST", `/bots/${botId}/cards/${seq}/secret`, { value, host });
      else await api("POST", `/bots/${botId}/cards/${seq}/dismiss`);
      setValue("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="card secret-card">
      <div className="card-head">
        <span className="logo-tile is-vault" aria-hidden="true"><Icon name="lock" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t("secret.title", { bot: bot?.name ?? "", name: card.name })}</p>
          <p className="card-sub">{t("secret.sub", { host: card.host })}</p>
        </div>
      </div>
      {card.reason && <p className="card-reason">{card.reason}</p>}
      {card.status === "pending" ? (
        <form
          className="secret-form"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) void run("save");
          }}
        >
          <label className="sr-only" htmlFor={`secret-${seq}`}>{t("secret.label", { name: card.name })}</label>
          <div className="input-affix">
            <input id={`secret-${seq}`} className="input" type={reveal ? "text" : "password"} value={value} onChange={(e) => setValue(e.target.value)} placeholder={t("secret.placeholder")} autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore="" data-lpignore="true" maxLength={8000} />
            <button type="button" className="icon-btn" aria-label={t(reveal ? "vault.hide" : "vault.show")} onClick={() => setReveal((v) => !v)}><Icon name={reveal ? "eyeOff" : "eye"} size={16} /></button>
          </div>
          <label className="secret-host">
            <span>{t("secret.host")}</span>
            <input className="input input-small" value={host} onChange={(e) => setHost(e.target.value)} spellCheck={false} autoCapitalize="off" />
          </label>
          <p className="card-sub secret-note"><Icon name="shield" size={14} /> <span>{t("secret.never", { bot: bot?.name ?? "" })}</span></p>
          <div className="card-actions">
            <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void run("skip")}>{t("secret.skip")}</button>
            <span className="spacer" />
            <button type="submit" className="btn btn-accent" disabled={busy !== null || !value.trim()}>{t(busy === "save" ? "common.saving" : "secret.save")}</button>
          </div>
          {error && <p className="card-error" role="alert">{error}</p>}
        </form>
      ) : (
        <p className={`card-outcome is-${card.status === "saved" ? "allowed" : "denied"}`}>
          <Icon name={card.status === "saved" ? "check" : "close"} size={14} />
          {card.status === "saved" ? t("secret.saved", { host: card.host }) : t("secret.skipped")}
        </p>
      )}
    </div>
  );
}

function CardFull({ card, botId, seq }: { card: Card; botId: string; seq: number }) {
  switch (card.type) {
    case "project_handoff": return <ProjectHandoffCardView card={card}/>;
    case "approval":
      return <Approval card={card} botId={botId} />;
    case "question":
      return isRichQuestion(card) ? <RichQuestion card={card} botId={botId} seq={seq} /> : <Question card={card} botId={botId} seq={seq} />; // L79 (TurnCards.tsx)
    case "elicit": return <ElicitCardView card={card} botId={botId} />; // MCP elicitation (ElicitCard.tsx)
    case "connect":
      return <Connect card={card} botId={botId} seq={seq} />;
    case "takeover":
      return <Takeover card={card} botId={botId} />;
    case "secret":
      return <Secret card={card} botId={botId} seq={seq} />;
    case "uncertain":
      return <Uncertain card={card} />;
    case "task":
      return <TaskCardView card={card} botId={botId} />;
    case "nudge":
      return <NudgeCardView card={card} botId={botId} />;
    case "spend":
      return <SpendCardView card={card} />;
    case "cap":
      return <CapCardView card={card} botId={botId} />;
    case "skill":
      return <SkillCardView card={card} botId={botId} seq={seq} />;
    case "apiconnector":
      return <ApiConnectorCardView card={card} botId={botId} seq={seq} />;
    case "memory":
      return <MemoryCardView card={card} botId={botId} seq={seq} />;
    case "mail":
      return <MailCardView card={card} botId={botId} />;
    case "disk":
      return <DiskCardView card={card} botId={botId} seq={seq} />;
    case "pastedsecret":
      return <PastedSecretCardView card={card} botId={botId} seq={seq} />;
    case "files":
      return <FilesCardView card={card} botId={botId} seq={seq} />;
    case "goal":
      return <GoalCardView card={card} botId={botId} />;
    case "failure":
      return <FailureCardView card={card} botId={botId} />;
    case "recruit":
      return <RecruitCardView card={card} botId={botId} seq={seq} />;
    case "view":
      return <ViewCardView card={card} botId={botId} seq={seq} />; // DS-Bot item 8
    case "poll":
      return <PollCardView card={card} />; // L184 (ChatPlus.tsx)
    case "trajectory":
      return <TrajectoryCardView card={card} botId={botId} />; // L158 « Créations »
    case "code":
      return <CodeBoxCard card={card} botId={botId} />; // L91 hidden code box
    case "pageloss":
      return <PageLossCardView card={card} botId={botId} seq={seq} />; // L157 « rien de perdu »
    case "claims":
      return <ClaimsCardView card={card} botId={botId} seq={seq} />; // « Faits validés » (ValidatedFacts.tsx)
    case "stepguide":
      return <StepGuideCardView card={card} botId={botId} seq={seq} />; // L153 / L145 « pas à pas »
    case "boardplan":
      return <BoardPlanCardView card={card} botId={botId} seq={seq} />; // L163 plan → tableau
    case "meetingactions":
      return <MeetingActionsCardView card={card} botId={botId} seq={seq} />; // V1-024 meeting actions → tableau
    case "batch":
      return <BatchCardView card={card} botId={botId} />; // L99 lots en parallèle
    default:
      return null;
  }
}

/**
 * Conversation épurée (lib/cleanchat.ts) : en Mode Simple, une carte résolue (ou « fichiers modifiés »)
 * se replie en une ligne dépliante au lieu de rester en pleine carte pour toujours dans l'historique.
 * En attente d'une décision : pleine carte, comme avant. Rien n'est retiré : le déplié est la carte entière.
 */
export function CardView({ card, botId, seq }: { card: Card; botId: string; seq: number }) {
  const simple = useSimpleMode((s) => s.simple);
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!simple || !cardFolds(card)) return <CardFull card={card} botId={botId} seq={seq} />;
  const title = cardFoldTitle(card as unknown as Record<string, unknown>) || t("clean.card.resolved");
  return (
    <div className="card-folded">
      <button type="button" className="card-folded-line" aria-expanded={open} title={open ? t("clean.card.hide") : t("clean.card.show")} onClick={() => setOpen((v) => !v)}>
        <Icon name="check" size={13} />
        <span className="truncate">{title}</span>
        <Icon name="chevronRight" size={13} className={open ? "is-rotated" : ""} />
      </button>
      {open && <CardFull card={card} botId={botId} seq={seq} />}
    </div>
  );
}

/* ---------- Wave 6: an email received at the bot's own address ---------- */

type MailCard = Extract<Card, { type: "mail" }>;
const AUTH_KEYS = ["spf", "dkim", "dmarc"] as const;

function MailCardView({ card, botId }: { card: MailCard; botId: string }) {
  const t = useT();
  const own = useStore((s) => !s.bots[botId]?.access);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const release = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/bots/${botId}/mail/${encodeURIComponent(card.mailId)}/release`);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`card mail-card is-${card.status}`}>
      <div className="card-head">
        <span className="logo-tile is-mail" aria-hidden="true"><Icon name="mail" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{card.subject}</p>
          <p className="card-sub">{t("mail.from", { from: card.from })}</p>
        </div>
        <span className={`mail-status is-${card.status}`}>{t(`mail.status.${card.status}`)}</span>
      </div>
      {card.snippet && <p className="mail-snippet">{card.snippet}</p>}
      <div className="mail-auth" aria-label={t("mail.authAria")}>
        {AUTH_KEYS.map((k) => (
          <span key={k} className={`auth-badge is-${card.auth[k] === "pass" ? "pass" : card.auth[k] === "fail" ? "fail" : "none"}`} title={t("mail.authTitle", { check: k.toUpperCase(), result: card.auth[k] })}>
            {k.toUpperCase()} {card.auth[k]}
          </span>
        ))}
        {card.spam > 0 && <span className={`auth-badge is-${card.spam >= 5 ? "fail" : "none"}`}>{t("mail.spam", { n: card.spam })}</span>}
      </div>
      <p className="card-note"><Icon name="shield" size={13} /> {card.status === "held" ? t("mail.heldNote") : t("mail.outsideNote")}</p>
      {card.status === "held" && own && (
        <div className="card-actions">
          <span className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={() => void release()}>{t(busy ? "common.saving" : "mail.release")}</button>
        </div>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}
