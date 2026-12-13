import { useEffect, type ReactNode } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { CREATION_KIND_ICON, CREATION_STATE, MISSION_STATE } from "../lib/missionView";
import type { CreationKind, CreationStatus, MissionStatus } from "../types";
import { BotAvatar } from "./Avatar";
import { StatusChip } from "./Capability";
import { Icon, type IconName } from "./Icon";
import { IconButton } from "./ui";

/**
 * The small pieces Missions and Créations share (MissionsView, MissionPage, CreationsView, CreationPage, the conversation's
 * chip): the operational state in a word and an icon (lib/missionView.ts — the companion's mood is never the state), a
 * création's status and kind, the progress bar (only a number the bot or the person gave), a bot by its companion.
 */
export function MissionStateChip({ state }: { state: MissionStatus }) {
  const t = useT();
  const s = MISSION_STATE[state];
  return <StatusChip tone={s.tone} icon={s.icon as IconName}>{t(`mission.status.${state}` as Key)}</StatusChip>;
}

export function CreationStatusChip({ status }: { status: CreationStatus }) {
  const t = useT();
  const s = CREATION_STATE[status];
  return <StatusChip tone={s.tone} icon={s.icon as IconName}>{t(`creation.status.${status}` as Key)}</StatusChip>;
}

export function KindLabel({ kind }: { kind: CreationKind }) {
  const t = useT();
  return <span className="work-kind"><Icon name={CREATION_KIND_ICON[kind] as IconName} size={13} />{t(`creation.kind.${kind}` as Key)}</span>;
}

/** A progress the server knows (0–100); nothing at all when it is unknown. */
export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  if (value === null) return null;
  return (
    <span className="work-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label}>
      <span className="work-progress-track"><span className="work-progress-fill" style={{ inlineSize: `${value}%` }} /></span>
      <span className="work-progress-n">{value} %</span>
    </span>
  );
}

/** A bot by its companion and name; a bot that is gone is said, never guessed. */
export function BotName({ botId, size = 20 }: { botId: string | null; size?: number }) {
  const t = useT();
  const bot = useStore((s) => (botId ? s.bots[botId] : undefined));
  if (!bot) return <span className="work-bot is-gone">{t("common.removedBot")}</span>;
  return <span className="work-bot"><BotAvatar bot={bot} size={size} named /><span className="truncate">{bot.name}</span></span>;
}

/** A filter of a list: a labelled select (a real form control, keyboard and screen readers as usual). */
export function FilterSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T | ""; options: { value: T; label: string }[]; onChange: (v: T | "") => void }) {
  const t = useT();
  return (
    <label className="work-filter">
      <span className="work-filter-label">{label}</span>
      <select className="input input-small" value={value} onChange={(e) => onChange(e.target.value as T | "")}>
        <option value="">{t("work.filter.any")}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** The search field of a list. */
export function SearchField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="work-search">
      <Icon name="search" size={16} />
      <input className="input" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} />
    </label>
  );
}

/** The header of a mission's or a création's page: back to the list, the title, actions. Focus goes to the title. */
export function WorkPageHead({ backLabel, onBack, titleId, title, children, actions }: { backLabel: string; onBack: () => void; titleId: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  useEffect(() => { document.getElementById(titleId)?.focus({ preventScroll: true }); }, [titleId]);
  return (
    <header className="work-page-head">
      <IconButton icon="arrowLeft" label={backLabel} className="work-back" onClick={onBack} />
      <div className="work-page-title">
        <h1 id={titleId} tabIndex={-1}>{title}</h1>
        {children && <div className="work-page-meta">{children}</div>}
      </div>
      {actions && <div className="work-page-actions">{actions}</div>}
    </header>
  );
}

/** A section of a page: a soft card with its heading. */
export function WorkSection({ id, icon, title, count, actions, children }: { id: string; icon: IconName; title: string; count?: number; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className={`home-section work-section is-${id}`} aria-labelledby={`work-${id}`}>
      <header className="home-section-head">
        <h2 id={`work-${id}`}><Icon name={icon} size={17} />{title}{!!count && <span className="home-count">{count}</span>}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}
