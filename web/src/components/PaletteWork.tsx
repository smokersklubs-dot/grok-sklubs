import { useMemo } from "react";
import { useT, type Key } from "../i18n";
import { CREATION_KIND_ICON, fold, MISSION_STATE, sortMissions } from "../lib/missionView";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { openCreation, openMission } from "../lib/workRoute";
import type { CreationSummary, MissionSummary } from "../types";
import { Icon, type IconName } from "./Icon";

/**
 * ⌘K finds missions and créations by their title (lot B): both lists are read when the palette opens; a match opens the
 * mission's or the création's page. At most five of each, missions in the list's order (a decision waiting first).
 */
export type WorkItem = { kind: "mission"; mission: MissionSummary } | { kind: "creation"; creation: CreationSummary };
const SHOWN = 5;

export function useWorkMatches(lower: string): WorkItem[] {
  const missions = useMissionList();
  const creations = useCreationList();
  return useMemo(() => {
    const q = fold(lower.trim());
    if (!q) return [];
    const m = sortMissions((missions.data ?? []).filter((x) => fold(x.title).includes(q))).slice(0, SHOWN).map((mission): WorkItem => ({ kind: "mission", mission }));
    const c = (creations.data ?? []).filter((x) => fold(x.title).includes(q)).slice(0, SHOWN).map((creation): WorkItem => ({ kind: "creation", creation }));
    return [...m, ...c];
  }, [lower, missions.data, creations.data]);
}

export function activateWork(item: WorkItem): void {
  if (item.kind === "mission") openMission(item.mission.id);
  else openCreation(item.creation.id);
}

export function WorkRow({ item }: { item: WorkItem }) {
  const t = useT();
  if (item.kind === "mission") {
    const m = item.mission;
    return (
      <>
        <span className="palette-icon"><Icon name="target" size={17} /></span>
        <span className="bot-row-text">
          <span className="bot-row-name truncate">{m.title}</span>
          <span className="bot-row-preview truncate"><Icon name={MISSION_STATE[m.state].icon as IconName} size={12} /> {t(`mission.status.${m.state}` as Key)}</span>
        </span>
      </>
    );
  }
  const c = item.creation;
  return (
    <>
      <span className="palette-icon"><Icon name={CREATION_KIND_ICON[c.kind] as IconName} size={17} /></span>
      <span className="bot-row-text">
        <span className="bot-row-name truncate">{c.title}</span>
        <span className="bot-row-preview truncate">{t(`creation.kind.${c.kind}` as Key)} · {t(`creation.status.${c.status}` as Key)}</span>
      </span>
    </>
  );
}
