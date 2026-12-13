import { useState } from "react";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import type { Capability } from "../../../server/src/clientshared/capabilities";
import type { CommandState } from "../types";
import { useCommand } from "./CommandView";
import { capabilityName, CapabilityRow } from "./Capability";
import { TeamCard } from "./TeamCards";
import { AgentProfile } from "./AgentProfile";
import { useWorkRoute } from "../lib/workRoute";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, Loading, Menu, MenuItem, useTick } from "./ui";
import { XCard, XHeader, XPage, XStat } from "./XField";

/**
 * Agents (docs/experience/MISE-EN-OEUVRE.md; drawn after the owner's mockup, docs/experience/XFIELD-PAGES.md): who is in
 * the team and what it can use — the counts by state, a card per agent (its plush companion, big and alive, role, state
 * in a word and an icon, what it does now; consumption and capabilities folded in « Détails »), the ways to add one
 * (create, team templates, catalogue, import), what the team can use (each capability available to at least one agent,
 * with how many) and the team's shared capabilities (models, computers, voice) with the capability contract. Lot C:
 * « Profil » opens the agent's profile (`?view=agents&agent=<id>`, AgentProfile.tsx); the advanced settings stay in
 * BotSettings.tsx. Lot D: each card shows the agent's capabilities as the server computes them (GET /api/capabilities).
 */
export function AgentsView() {
  const agent = useWorkRoute((w) => w.agent);
  return agent ? <AgentProfile id={agent} /> : <AgentsList />;
}

function AgentsList() {
  const t = useT();
  const { view, error, load } = useCommand();
  const caps = useCapabilities();
  const now = useTick(15_000);
  const [addOpen, setAddOpen] = useState(false);
  const { openModal } = useStore.getState();
  const cards = view?.cards ?? null;
  const team = (cards ?? []).slice().sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
  const teamCaps = (["models", "computer", "voice"] as const).map((id) => caps.byId(id)).filter((c): c is Capability => !!c);
  const add = (run: () => void) => { setAddOpen(false); run(); };
  const n = (s: CommandState) => team.filter((c) => c.state === s).length;
  // What the team can use: every capability available to at least one agent (lot D, GET /api/capabilities `agents`).
  const usable = new Map<string, { cap: Capability; agents: number }>();
  for (const a of caps.agents) for (const c of a.capabilities) {
    if (c.state !== "available" || c.id.startsWith("channel:")) continue;
    const u = usable.get(c.id);
    if (u) u.agents++; else usable.set(c.id, { cap: c, agents: 1 });
  }
  const skills = [...usable.values()].sort((a, b) => b.agents - a.agents);
  return (
    <XPage className="agents-view" labelledBy="agents-title">
      <XHeader titleId="agents-title" title={t("dest.agents")} badge={t("xf.agents.badge")} lead={cards ? `${tn("agents.lead", cards.length)} · ${t("xf.agents.leadMore")}` : undefined} actions={
        <>
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "createBot" })}><Icon name="sparkle" size={18} />{t("sidebar.newBot")}</button>
          <span className="menu-wrap">
            <button type="button" className="btn" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}><Icon name="plus" size={18} />{t("agents.moreWays")}</button>
            <Menu open={addOpen} onClose={() => setAddOpen(false)} align="right" label={t("agents.moreWays")}>
              <MenuItem icon="star" onClick={() => add(() => openModal({ kind: "templates" }))}>{t("tpl.open")}…</MenuItem>
              <MenuItem icon="book" onClick={() => add(() => openModal({ kind: "catalogue" }))}>{t("cat.open")}…</MenuItem>
              <MenuItem icon="upload" onClick={() => add(() => openModal({ kind: "templates", tab: "file" }))}>{t("tpl.importFile")}…</MenuItem>
              <MenuItem icon="users" onClick={() => add(() => openModal({ kind: "teamMdImport" }))}>{t("tmd.menuImport")}…</MenuItem>
              <MenuItem icon="chat" onClick={() => add(() => openModal({ kind: "createRoom" }))}>{t("palette.cmd.newRoom")}</MenuItem>
            </Menu>
          </span>
        </>
      } />
      <div className="dest-body">
        {error && <div className="home-error"><ErrorNote>{error}</ErrorNote><button type="button" className="btn btn-small" onClick={() => void load()}>{t("cap.action.retry")}</button></div>}
        {!cards && !error && <Loading label={t("agents.loading")} />}
        {cards && !cards.length && <Empty icon="users" title={t("home.noTeam")}>{t("home.noTeamHint")}</Empty>}
        {team.length > 0 && (
          <div className="xf-stats xf-agent-stats" role="list">
            <div role="listitem"><XStat compact index={0} layout="value-first" icon="users" tone="violet" label={t("xf.agents.active")} value={team.length} /></div>
            <div role="listitem"><XStat compact index={1} layout="value-first" icon="bolt" tone="violet" label={t("command.state.working")} value={n("working") + n("waiting")} /></div>
            <div role="listitem"><XStat compact index={2} layout="value-first" icon="pause" tone="sun" label={t("command.state.paused")} value={n("paused")} /></div>
            <div role="listitem"><XStat compact index={3} layout="value-first" icon="moon" tone="sky" label={t("command.state.idle")} value={n("idle")} /></div>
            <div role="listitem"><XStat compact index={4} layout="value-first" icon="layers" tone="violet" label={t("xf.agents.skills")} value={skills.length} /></div>
          </div>
        )}
        {team.length > 0 && <div className="team-grid xf-agent-grid">{team.map((c, i) => <TeamCard key={c.botId} card={c} now={now} index={i} caps={caps.agents.find((a) => a.botId === c.botId)?.capabilities} />)}</div>}
        {skills.length > 0 && (
          <XCard id="team-skills" icon="layers" title={t("xf.agents.teamSkills")} sub={t("xf.agents.teamSkillsLead")} index={14}
            extra={<button type="button" className="btn xf-btn-soft" onClick={() => openModal({ kind: "catalogue", tab: "skills" })}><Icon name="settings" size={16} />{t("xf.agents.manageSkills")}</button>}>
            <ul className="xf-skill-strip">
              {skills.slice(0, 6).map((s) => (
                <li key={s.cap.id}><Icon name={SKILL_ICON[s.cap.id] ?? "bolt"} size={22} /><span><b>{capabilityName(s.cap, t)}</b><span className="muted">{tn("xf.agents", s.agents)}</span></span></li>
              ))}
            </ul>
          </XCard>
        )}
        {teamCaps.length > 0 && (
          <XCard id="agents-caps" icon="plug" title={t("agents.capabilities")} index={15} className="is-quiet">
            <ul className="cap-list">{teamCaps.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>
          </XCard>
        )}
      </div>
    </XPage>
  );
}

const SKILL_ICON: Record<string, IconName> = { models: "brain", computer: "monitor", voice: "mic", images: "image", video: "film", web: "globe", search: "search", email: "mail", files: "folder", memory: "brain", browser: "globe", phone: "phone" };
