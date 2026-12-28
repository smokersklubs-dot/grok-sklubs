/** Social Studio — small shared pieces: a network's mark, a status pill, a Higgsfield 3D icon, an empty state. */
import type { ReactNode } from "react";
import { useT, type Key } from "../../i18n";
import { Icon, type IconName } from "../Icon";
import { LOGO_LETTERS, LOGO_PATHS } from "./networkLogos";
import type { DeliveryStatus } from "./socialApi";

/** The network's official mark (monochrome, Simple Icons, CC0), or its lettered badge; named for screen readers. */
export function NetworkLogo({ id, label, size = 22 }: { id: string; label?: string; size?: number }) {
  const path = LOGO_PATHS[id];
  return (
    <span className={`sx-logo sx-logo-${id}`} style={{ inlineSize: size, blockSize: size }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {path ? <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} aria-hidden="true" focusable="false"><path d={path} fill="currentColor" /></svg>
        : <span className="sx-logo-letters">{LOGO_LETTERS[id] ?? "?"}</span>}
    </span>
  );
}

const TONE: Record<string, { tone: string; icon: IconName }> = {
  draft: { tone: "", icon: "edit" }, awaiting_approval: { tone: "is-warn", icon: "hand" }, scheduled: { tone: "is-info", icon: "clock" },
  publishing: { tone: "is-info", icon: "send" }, published: { tone: "is-ok", icon: "check" }, failed: { tone: "is-danger", icon: "alert" },
  remote_pending: { tone: "is-info", icon: "clock" }, remote_unknown: { tone: "is-warn", icon: "eye" }, remote_deleted: { tone: "", icon: "close" },
  needs_check: { tone: "is-warn", icon: "eye" }, cancelled: { tone: "", icon: "close" }, partial: { tone: "is-warn", icon: "alert" },
};
/** A state in a word and an icon, never by colour alone. */
export function StatusPill({ status }: { status: DeliveryStatus | string }) {
  const t = useT();
  const s = TONE[status] ?? TONE.draft;
  return <span className={`status-chip ${s.tone}`}><Icon name={s.icon} size={13} />{t(`social.status.${status}` as Key)}</span>;
}

/** One of the Higgsfield 3D pastel icons (static assets, decorative). */
export function XIcon({ name, size = 48 }: { name: "social" | "publish" | "approval" | "report" | "image" | "missions"; size?: number }) {
  return <img className="sx-xicon" src={`/xfield/icons/${name}-${size > 64 ? 192 : 96}.webp`} srcSet={`/xfield/icons/${name}-96.webp 1x, /xfield/icons/${name}-192.webp 2x`} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="async" />;
}

export function EmptyState({ icon, title, text, action }: { icon: "social" | "publish" | "approval" | "report" | "image" | "missions"; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="sx-empty">
      <XIcon name={icon} size={88} />
      <p className="sx-empty-title">{title}</p>
      {text && <p className="sx-empty-text">{text}</p>}
      {action}
    </div>
  );
}

export const when = (iso: string | number | null, locale: string, withDay = true) => {
  if (iso === null) return "";
  const d = new Date(iso);
  return d.toLocaleString(locale, withDay ? { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
};
export const issueText = (t: ReturnType<typeof useT>, code: string, vars?: Record<string, string | number>) => t(`social.issue.${code}` as Key, vars);
