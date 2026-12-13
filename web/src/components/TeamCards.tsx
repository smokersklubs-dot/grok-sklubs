import { useState } from "react";
import { Menu, MenuItem } from "./ui";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { CommandCard, CommandState } from "../types";
import { compactNumber, money } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { nowLine, STATE_ICON } from "./CommandView";
import { capabilityName, CapabilityStateChip, StatusChip } from "./Capability";
import { needsAttention, type Capability } from "../../../server/src/clientshared/capabilities";
import { Icon } from "./Icon";
import { openAgent } from "../lib/workRoute";

/**
 * The team at a glance (Accueil) and the team page (Agents): one card per bot — its plush companion (its identity), its
 * name and role, its state in a word and an icon (never a colour alone, never its expression), what it does now.
 * « Profil » opens the agent's profile (AgentProfile.tsx, lot C: identity, voice, brain, capabilities, limits, activity);
 * today's consumption is one line on the Agents page. Lot D: on the Agents page, its capabilities from the server in one line.
 * Data: the « Centre de commandement » cards (GET /api/command, CommandView.tsx useCommand).
 */
export const STATE_TONE: Record<CommandState, "ok" | "warn" | "danger" | "info" | "neutral"> = {
  working: "ok", waiting: "warn", error: "danger", paused: "neutral", idle: "neutral",
};

export function TeamCard({ card: c, now, compact = false, caps }: { card: CommandCard; now: number; compact?: boolean; caps?: Capability[] }) {
  const t = useT();
  const owned = useStore((s) => !!s.bots[c.botId] && !s.bots[c.botId].access);
  const known = useStore((s) => !!s.bots[c.botId]);
  const { selectBot, openBotSettings } = useStore.getState();
  const line = nowLine(c, now, t);
  const [more,setMore]=useState(false);
  const avatar = { id: c.botId, shape: c.shape, color: c.color, name: c.name, primary: c.primary, character: c.character };
  const titleId = `team-card-${compact ? "c" : "f"}-${c.botId}`;
  return (
    <article className={`team-card is-${c.state} ${compact ? "is-compact" : ""}${c.primary ? " is-primary" : ""}`} aria-labelledby={titleId}>
      <div className="team-card-head">
        <BotAvatar bot={avatar} size={compact ? 44 : 64} badge />
        <div className="team-card-id">
          <h3 id={titleId} className="team-card-name truncate">{c.name}{c.primary && !compact && <Icon name="star" size={14} className="team-card-star" />}</h3>
          {(c.label || c.shared) && <p className="team-card-role truncate">{c.label || t("command.sharedBy", { owner: c.shared!.ownerName, ws: c.shared!.workspaceName })}</p>}
          <StatusChip tone={STATE_TONE[c.state]} icon={STATE_ICON[c.state]}>{t(`command.state.${c.state}` as Key)}</StatusChip>
        </div>
      </div>
      <p className="team-card-now"><Icon name={line.icon} size={14} /><span>{c.mission && !compact ? c.mission.title : line.text}</span></p>
      {!compact&&(c.usage||(caps&&caps.length>0))&&<details className="team-card-details"><summary>{t("agents.details")}</summary>{c.usage&&<p className="team-card-usage muted small">{t("agents.today")} · {money(c.usage.usd)} · {compactNumber(c.usage.tokens)} {t("agents.tokens")}</p>}{caps&&caps.length>0&&<AgentCapsLine caps={caps}/>}</details>}
      <div className="team-card-actions">
        <button type="button" className="btn btn-small" disabled={!known || !c.can.chat} onClick={() => selectBot(c.botId)}>
          <Icon name="chat" size={15} />{t("agents.talk")}<span className="sr-only"> — {c.name}</span>
        </button>
        {known && compact && (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => openAgent(c.botId)}>
            <Icon name="user" size={15} />{t("agents.profile")}<span className="sr-only"> — {c.name}</span>
          </button>
        )}
        {!compact && owned && (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => openBotSettings(c.botId)}>
            <Icon name="settings" size={15} />{t("agents.settings")}<span className="sr-only"> — {c.name}</span>
          </button>
        )}
        {!compact&&known&&<span className="menu-wrap owner-agent-more"><button type="button" className="icon-btn" aria-label={t("sidebar.botMenu",{name:c.name})} aria-haspopup="menu" aria-expanded={more} onClick={()=>setMore(v=>!v)}><Icon name="more" size={18}/></button><Menu open={more} onClose={()=>setMore(false)} align="right" label={t("sidebar.botMenu",{name:c.name})}><MenuItem icon="user" onClick={()=>{setMore(false);openAgent(c.botId);}}>{t("agents.profile")}</MenuItem>{owned&&<MenuItem icon="settings" onClick={()=>{setMore(false);openBotSettings(c.botId);}}>{t("agents.settings")}</MenuItem>}</Menu></span>}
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
