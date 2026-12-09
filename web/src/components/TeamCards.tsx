import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { CommandCard, CommandState } from "../types";
import { compactNumber, money } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { nowLine, STATE_ICON } from "./CommandView";
import { StatusChip } from "./Capability";
import { Icon } from "./Icon";

/**
 * The team at a glance (Accueil) and the team page (Agents): one card per bot — its plush companion (its identity), its
 * name and role, its state in a word and an icon (never a colour alone, never its expression), what it does now. The
 * model, its computer and today's consumption are details, folded away on the Agents page and absent from Accueil.
 * Data: the « Centre de commandement » cards (GET /api/command, CommandView.tsx useCommand).
 */
export const STATE_TONE: Record<CommandState, "ok" | "warn" | "danger" | "info" | "neutral"> = {
  working: "info", waiting: "warn", error: "danger", paused: "neutral", idle: "neutral",
};

export function TeamCard({ card: c, now, compact = false }: { card: CommandCard; now: number; compact?: boolean }) {
  const t = useT();
  const owned = useStore((s) => !!s.bots[c.botId] && !s.bots[c.botId].access);
  const known = useStore((s) => !!s.bots[c.botId]);
  const { selectBot, openBotSettings } = useStore.getState();
  const line = nowLine(c, now, t);
  const avatar = { id: c.botId, shape: c.shape, color: c.color, name: c.name, primary: c.primary, character: c.character };
  const titleId = `team-card-${compact ? "c" : "f"}-${c.botId}`;
  return (
    <article className={`team-card is-${c.state} ${compact ? "is-compact" : ""}`} aria-labelledby={titleId}>
      <div className="team-card-head">
        <BotAvatar bot={avatar} size={compact ? 44 : 64} badge />
        <div className="team-card-id">
          <h3 id={titleId} className="team-card-name truncate">{c.name}</h3>
          {(c.label || c.shared) && <p className="team-card-role truncate">{c.label || t("command.sharedBy", { owner: c.shared!.ownerName, ws: c.shared!.workspaceName })}</p>}
          <StatusChip tone={STATE_TONE[c.state]} icon={STATE_ICON[c.state]}>{t(`command.state.${c.state}` as Key)}</StatusChip>
        </div>
      </div>
      <p className="team-card-now"><Icon name={line.icon} size={14} /><span>{c.mission && !compact ? c.mission.title : line.text}</span></p>
      {!compact && (c.model || c.computer || c.usage) && (
        <details className="team-card-details">
          <summary>{t("agents.details")}</summary>
          <dl>
            {c.model && <div><dt>{t("agents.model")}</dt><dd>{c.model.ref}</dd></div>}
            {c.computer && <div><dt>{t("agents.computer")}</dt><dd>{t(`agents.power.${c.computer.power}` as Key)}</dd></div>}
            {c.usage && <div><dt>{t("agents.today")}</dt><dd>{money(c.usage.usd)} · {compactNumber(c.usage.tokens)} {t("agents.tokens")}</dd></div>}
          </dl>
        </details>
      )}
      <div className="team-card-actions">
        <button type="button" className="btn btn-small" disabled={!known || !c.can.chat} onClick={() => selectBot(c.botId)}>
          <Icon name="chat" size={15} />{t("agents.talk")}<span className="sr-only"> — {c.name}</span>
        </button>
        {!compact && owned && (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => openBotSettings(c.botId)}>
            <Icon name="settings" size={15} />{t("agents.settings")}<span className="sr-only"> — {c.name}</span>
          </button>
        )}
      </div>
    </article>
  );
}
