import { useState, type CSSProperties } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { CommandCard, CommandState } from "../types";
import { compactNumber, money } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { nowLine, STATE_ICON } from "./commandShared";
import { capabilityName, CapabilityStateChip } from "./Capability";
import { needsAttention, type Capability } from "../../../server/src/clientshared/capabilities";
import { Icon } from "./Icon";
import { Menu, MenuItem } from "./ui";
import { XPill, type XTone } from "./XField";
import { openAgent } from "../lib/workRoute";

/**
 * The team page (Agents), drawn after the owner's mockup (docs/experience/XFIELD-PAGES.md): one card per bot — its plush
 * companion, big and alive (its identity; it plays when touched), its name and role, its state in a word and an icon
 * (never a colour alone, never its expression), what it does now on a soft line, « Détails » folding today's consumption
 * and its capabilities (lot D, from the server), then « Discuter », « Réglages » and « … » (the profile, lot C).
 * Data: the « Centre de commandement » cards (GET /api/command, CommandView.tsx useCommand).
 */
export const STATE_TONE: Record<CommandState, "ok" | "warn" | "danger" | "info" | "neutral"> = {
  working: "ok", waiting: "warn", error: "danger", paused: "neutral", idle: "neutral",
};
const STATE_PILL: Record<CommandState, XTone> = { working: "mint", waiting: "sun", error: "danger", paused: "neutral", idle: "neutral" };

export function TeamCard({ card: c, now, caps, index = 0 }: { card: CommandCard; now: number; caps?: Capability[]; index?: number }) {
  const t = useT();
  const owned = useStore((s) => !!s.bots[c.botId] && !s.bots[c.botId].access);
  const known = useStore((s) => !!s.bots[c.botId]);
  const { selectBot, openBotSettings } = useStore.getState();
  const [menu, setMenu] = useState(false);
  const line = nowLine(c, now, t);
  const avatar = { id: c.botId, shape: c.shape, color: c.color, name: c.name, primary: c.primary, character: c.character };
  const titleId = `team-card-${c.botId}`;
  const hasDetails = !!c.usage || (caps && caps.length > 0);
  return (
    <article className={`team-card xf-card xf-agent is-${c.state} ${c.primary ? "is-primary" : ""}`} aria-labelledby={titleId} style={{ "--i": index + 5 } as CSSProperties}>
      <div className="team-card-head">
        <span className="xf-agent-mascot"><BotAvatar bot={avatar} size={66} interactive missionState={c.state} /></span>
        <div className="team-card-id">
          <h3 id={titleId} className="team-card-name truncate">{c.name}{c.primary && <span className="xf-star" title={t("xf.agents.lead")}><Icon name="star" size={13} /><span className="sr-only">{t("xf.agents.lead")}</span></span>}</h3>
          {(c.label || c.shared) && <p className="team-card-role truncate">{c.label || t("command.sharedBy", { owner: c.shared!.ownerName, ws: c.shared!.workspaceName })}</p>}
          <XPill tone={STATE_PILL[c.state]} icon={STATE_ICON[c.state]}>{t(`command.state.${c.state}` as Key)}</XPill>
        </div>
      </div>
      <p className={`team-card-now xf-agent-now is-${c.state}`}><Icon name={line.icon} size={16} /><span>{c.mission ? c.mission.title : line.text}</span></p>
      {hasDetails && (
        <details className="team-card-details">
          <summary><Icon name="chevronRight" size={14} />{t("xf.agents.details")}</summary>
          {c.usage && <p className="team-card-usage muted small">{t("agents.today")} · {money(c.usage.usd)} · {compactNumber(c.usage.tokens)} {t("agents.tokens")}</p>}
          {caps && caps.length > 0 && <AgentCapsLine caps={caps} />}
        </details>
      )}
      <div className="team-card-actions">
        <button type="button" className="btn btn-small xf-agent-talk" disabled={!known || !c.can.chat} onClick={() => selectBot(c.botId)}>
          <Icon name="chat" size={16} />{t("agents.talk")}<span className="sr-only"> — {c.name}</span>
        </button>
        {owned ? (
          <button type="button" className="btn btn-small xf-btn-soft" onClick={() => openBotSettings(c.botId)}>
            <Icon name="settings" size={16} />{t("agents.settings")}<span className="sr-only"> — {c.name}</span>
          </button>
        ) : known && (
          <button type="button" className="btn btn-small xf-btn-soft" onClick={() => openAgent(c.botId)}>
            <Icon name="user" size={16} />{t("agents.profile")}<span className="sr-only"> — {c.name}</span>
          </button>
        )}
        {known && (
          <span className="menu-wrap xf-agent-more">
            <button type="button" className="icon-btn" aria-haspopup="menu" aria-expanded={menu} aria-label={t("xf.agents.more", { name: c.name })} onClick={() => setMenu((v) => !v)}><Icon name="more" size={18} /></button>
            <Menu open={menu} onClose={() => setMenu(false)} align="right" label={t("xf.agents.more", { name: c.name })}>
              <MenuItem icon="user" onClick={() => { setMenu(false); openAgent(c.botId); }}>{t("agents.profile")}</MenuItem>
              {owned && <MenuItem icon="settings" onClick={() => { setMenu(false); openBotSettings(c.botId); }}>{t("agents.settings")}</MenuItem>}
            </Menu>
          </span>
        )}
      </div>
    </article>
  );
}

/** Lot D: the agent's capabilities from the server, in one line — how many work, and what needs setting up (by name). */
function AgentCapsLine({ caps }: { caps: Capability[] }) {
  const t = useT();
  const counted = caps.filter((x) => !x.id.startsWith("channel:"));
  const ready = counted.filter((x) => x.state === "available").length;
  const need = counted.filter(needsAttention);
  return (
    <div className="team-card-caps">
      <span className="muted small"><Icon name="bolt" size={13} />{t("agents.capsLine", { ready, total: counted.length })}</span>
      {need.length > 0 && <span className="small team-card-need"><CapabilityStateChip state={need[0].state} />{need.slice(0, 3).map((x) => capabilityName(x, t)).join(", ")}</span>}
    </div>
  );
}
