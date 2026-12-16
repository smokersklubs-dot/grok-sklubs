import { useState } from "react";
import { tn, useT } from "../i18n";
import { OwnerKpis, OwnerPanel, OwnerEmpty } from "./OwnerOverview";
import { Icon } from "./Icon";
import { useServerData } from "../lib/useServerData";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import type { Capability } from "../../../server/src/clientshared/capabilities";
import { useCommand } from "./CommandView";
import { CapabilityRow } from "./Capability";
import { DestinationHeader } from "./DestinationNav";
import { TeamCard } from "./TeamCards";
import { AgentProfile } from "./AgentProfile";
import { useWorkRoute } from "../lib/workRoute";
import { Empty, ErrorNote, Loading, Menu, MenuItem, useTick } from "./ui";

/**
 * Agents (docs/experience/MISE-EN-OEUVRE.md): who is in the team and what it can use — a card per agent (its plush
 * companion, role, state in a word and an icon, what it does now; model, computer and consumption folded in
 * « Détails »), the ways to add one (create, team templates, catalogue, import), and the team's shared capabilities
 * (models, computers, voice) with the capability contract. Lot C: « Profil » opens the agent's profile
 * (`?view=agents&agent=<id>`, AgentProfile.tsx); the advanced settings stay in BotSettings.tsx. Lot D: each card shows the
 * agent's capabilities as the server computes them (GET /api/capabilities `agents`).
 */
export function AgentsView() {
  const agent = useWorkRoute((w) => w.agent);
  return agent ? <AgentProfile key={agent} id={agent} /> : <AgentsList />;
}

function AgentsList() {
  const t = useT();
  const { view, error, load } = useCommand();
  const caps = useCapabilities();
  const now = useTick(15_000);
  const [addOpen, setAddOpen] = useState(false);
  const { openModal } = useStore.getState();
  const cards = view?.cards ?? null;
  const online=useStore(s=>s.online);
  const known=online&&!!cards&&!error;
  const library=useServerData("/skills-library",parseInstalledSkills,["roster"]);
  const skills=library.data;
  const team = (cards ?? []).slice().sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
  const teamCaps = (["models", "computer", "voice"] as const).map((id) => caps.byId(id)).filter((c): c is Capability => !!c);
  const add = (run: () => void) => { setAddOpen(false); run(); };
  return (
    <section className="main dest-page agents-view" aria-labelledby="agents-title">
      <DestinationHeader titleId="agents-title" title={t("dest.agents")} badge={t("ownerUI.team")} lead={cards ? tn("agents.lead", cards.length) : undefined} actions={
        <>
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "createBot" })}>{t("sidebar.newBot")}</button>
          <span className="menu-wrap">
            <button type="button" className="btn" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>{t("agents.moreWays")}</button>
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
      <div className="dest-body owner-agents-grid">
        <OwnerKpis page="agents" curves={false} trends={false} items={[{icon:"users",label:t("ownerUI.activeAgents"),value:known?cards!.filter(c=>c.state!=="paused"&&c.state!=="idle").length:null},{icon:"bolt",label:t("command.state.working"),labelTone:"ok",value:known?cards!.filter(c=>c.state==="working").length:null},{icon:"pause",label:t("command.state.paused"),labelTone:"warn",tone:"warn",value:known?cards!.filter(c=>c.state==="paused").length:null},{icon:"moon",label:t("command.state.idle"),labelTone:"neutral",value:known?cards!.filter(c=>c.state==="idle").length:null},{icon:"layers",label:t("ownerUI.skills"),value:online&&skills&&!library.error?skills.length:null,onClick:()=>useStore.getState().openAppSettings("skills")}]}/>
        {error && <div className="home-error"><ErrorNote>{error}</ErrorNote><button type="button" className="btn btn-small" onClick={() => void load()}>{t("cap.action.retry")}</button></div>}
        {!cards && !error && <Loading label={t("agents.loading")} />}
        {cards && !cards.length && <Empty icon="users" title={t("home.noTeam")}>{t("home.noTeamHint")}</Empty>}
        {team.length > 0 && <div className="team-grid">{team.map((c) => <TeamCard key={c.botId} card={c} now={now} caps={caps.agents.find((a) => a.botId === c.botId)?.capabilities} />)}</div>}
        <OwnerPanel title={t("ownerUI.teamSkills")} icon="layers" action={<button type="button" className="btn btn-small" onClick={()=>useStore.getState().openAppSettings("skills")}><Icon name="settings" size={14}/>{t("ownerUI.manageSkills")}</button>}><p className="dest-lead">{t("ownerUI.skillsLead")}</p>{skills&&online&&!library.error?skills.length?<div className="owner-skill-grid">{skills.slice(0,6).map(x=><button type="button" className="owner-skill" key={x.id} onClick={()=>useStore.getState().openAppSettings("skills")}><Icon name="book" size={20}/><span><strong>{x.title}</strong><small>{t("ownerUI.agentCount",{n:x.addedTo})}</small></span></button>)}</div>:<OwnerEmpty/>:<OwnerEmpty unknown/>}</OwnerPanel>
        {teamCaps.length > 0 && (
          <section className="home-section" aria-labelledby="agents-caps">
            <header className="home-section-head"><h2 id="agents-caps">{t("agents.capabilities")}</h2></header>
            <ul className="cap-list">{teamCaps.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>
          </section>
        )}
      </div>
    </section>
  );
}

function parseInstalledSkills(raw:unknown):{id:string;title:string;addedTo:number}[]|null {
 if(!raw||typeof raw!=="object"||!("skills" in raw)||!Array.isArray(raw.skills))return null;
 const result:{id:string;title:string;addedTo:number}[]=[];
 for(const x of raw.skills){if(!x||typeof x.id!=="string"||typeof x.title!=="string"||!Number.isInteger(x.addedTo)||x.addedTo<0)return null;if(x.addedTo>0)result.push({id:x.id,title:x.title,addedTo:x.addedTo});}
 return result;
}
