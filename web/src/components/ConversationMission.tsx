import { useEffect, useState, type KeyboardEvent } from "react";
import { useT, type Key } from "../i18n";
import { MISSION_STATE, sortMissions } from "../lib/missionView";
import { useMission, useMissionList } from "../lib/useWorkData";
import { PHONE_QUERY, useMedia } from "../lib/useMedia";
import { openMission } from "../lib/workRoute";
import type { Bot, MissionSummary } from "../types";
import { CreationCard } from "./CreationsView";
import { Icon, type IconName } from "./Icon";
import { MissionPage } from "./MissionPage";
import { Empty, Loading, useTick } from "./ui";

/**
 * A conversation linked to a mission (dossier §4: « la conversation garde les échanges, la mission porte le travail, la
 * création garde le résultat »): a chip in the conversation's header names the mission and its state and opens it; on a
 * phone the conversation becomes three successive surfaces — Discussion (the chat), Travail (the mission's page) and
 * Résultat (its créations) — as tabs under the header. Data: GET /api/missions?conversation=<bot>:<generation>.
 */
export type Surface = "discussion" | "work" | "result";
export const SURFACES: Surface[] = ["discussion", "work", "result"];

/** The missions of this conversation, the one that needs the person first. Rooms and unknown bots have none. */
export function useConversationMissions(bot: Bot | undefined, generation: number): MissionSummary[] {
  const enabled = bot?.kind === "agent";
  const list = useMissionList({ conversation: `${bot?.id ?? ""}:${generation}` }, enabled);
  return enabled && list.data ? sortMissions(list.data) : [];
}

/** The header's chip: the mission's title and its state in a word and an icon; « +N » when there are more. */
export function MissionChip({ missions }: { missions: MissionSummary[] }) {
  const t = useT();
  const m = missions[0];
  if (!m) return null;
  const s = MISSION_STATE[m.state];
  return (
    <button type="button" className={`mission-chip is-${s.tone}`} onClick={() => openMission(m.id)} title={t("mission.chipTitle", { title: m.title })} data-mission={m.id}>
      <Icon name="target" size={14} />
      <span className="mission-chip-title truncate">{m.title}</span>
      <span className="mission-chip-state"><Icon name={s.icon as IconName} size={12} />{t(`mission.status.${m.state}` as Key)}</span>
      {missions.length > 1 && <span className="mission-chip-more">+{missions.length - 1}</span>}
    </button>
  );
}

/** On a phone, which surface of the conversation is shown (always the discussion elsewhere, or without a mission). */
export function useSurface(botId: string, hasMission: boolean): [Surface, (s: Surface) => void] {
  const phone = useMedia(PHONE_QUERY);
  const [surface, setSurface] = useState<Surface>("discussion");
  useEffect(() => setSurface("discussion"), [botId]);
  return [phone && hasMission ? surface : "discussion", setSurface];
}

/** The three tabs under the header (phone only). Real tabs: arrow keys move between them. */
export function SurfaceTabs({ surface, onChange, results }: { surface: Surface; onChange: (s: Surface) => void; results: number }) {
  const t = useT();
  const move = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const rtl = document.documentElement.dir === "rtl";
    const next = SURFACES[(i + (rtl ? -d : d) + SURFACES.length) % SURFACES.length];
    onChange(next);
    document.getElementById(`surface-tab-${next}`)?.focus();
  };
  return (
    <div className="surface-tabs" role="tablist" aria-label={t("surface.label")}>
      {SURFACES.map((s, i) => (
        <button key={s} id={`surface-tab-${s}`} type="button" role="tab" aria-selected={surface === s} aria-controls={`surface-${s}`} tabIndex={surface === s ? 0 : -1}
          className={`surface-tab${surface === s ? " is-active" : ""}`} onClick={() => onChange(s)} onKeyDown={(e) => move(e, i)}>
          {t(`surface.${s}` as Key)}{s === "result" && results > 0 && <span className="home-count">{results}</span>}
        </button>
      ))}
    </div>
  );
}

/** « Travail » and « Résultat » of the conversation's mission. */
export function SurfaceBody({ surface, mission }: { surface: Exclude<Surface, "discussion">; mission: MissionSummary }) {
  return (
    <div className="surface-body" role="tabpanel" id={`surface-${surface}`} aria-labelledby={`surface-tab-${surface}`}>
      {surface === "work" ? <MissionPage id={mission.id} embedded /> : <MissionResults id={mission.id} />}
    </div>
  );
}

function MissionResults({ id }: { id: string }) {
  const t = useT();
  const m = useMission(id);
  const now = useTick(60_000);
  if (!m.data) return m.error ? <p className="muted surface-pad">{m.error}</p> : <Loading label={t("mission.loading")} />;
  const list = m.data.creations;
  return (
    <div className="surface-pad">
      {list.length ? <ul className="creation-grid is-compact">{list.map((c) => <li key={c.id}><CreationCard c={c} now={now} /></li>)}</ul>
        : <Empty icon="layers" title={t("mission.noCreation")}>{t("surface.noResultText")}</Empty>}
    </div>
  );
}
