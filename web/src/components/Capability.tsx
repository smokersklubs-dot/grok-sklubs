import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { Capability, CapabilityAction, CapabilityState } from "../../../server/src/clientshared/capabilities";
import { Icon, type IconName } from "./Icon";

/**
 * The capability contract on screen (server/src/clientshared/capabilities.ts): a state chip (a word and an icon, never
 * the colour alone), the concrete reason, and the action that resolves it. Used wherever a feature is gated in the
 * destinations (Accueil, Applications, Connaissances, Agents).
 */
export const STATE_ICON: Record<CapabilityState, IconName> = {
  available: "check", needs_setup: "wrench", not_allowed: "lock", temporarily_unavailable: "alert", not_delivered: "clock", not_supported: "info",
};
const TONE: Record<CapabilityState, "ok" | "warn" | "danger" | "neutral" | "info"> = {
  available: "ok", needs_setup: "warn", not_allowed: "neutral", temporarily_unavailable: "danger", not_delivered: "info", not_supported: "neutral",
};

/** A status in a word and an icon, on its soft colour. Tones: ok, warn, danger, info, neutral. */
export function StatusChip({ tone, icon, children }: { tone: "ok" | "warn" | "danger" | "info" | "neutral"; icon: IconName; children: string }) {
  return <span className={`status-chip is-${tone}`}><Icon name={icon} size={13} />{children}</span>;
}

export function CapabilityStateChip({ state }: { state: CapabilityState }) {
  const t = useT();
  return <StatusChip tone={TONE[state]} icon={STATE_ICON[state]}>{t(`cap.state.${state}`)}</StatusChip>;
}

/** The capability's name: a built-in one by its id, a tool or an app account by its own name. */
export function capabilityName(c: Capability, t: (k: Key, p?: Record<string, string | number>) => string): string {
  if (c.id.startsWith("tool:") || c.id.startsWith("app:")) return String(c.params?.name ?? c.id.slice(c.id.indexOf(":") + 1));
  return t(`cap.name.${c.id}` as Key);
}

export const CAPABILITY_ICON: Record<string, IconName> = {
  models: "brain", computer: "monitor", devices: "cursor", voice: "mic", telephony: "phone", push: "bell", images: "image", video: "film", network: "globe",
};
export const capabilityIcon = (c: Capability): IconName => CAPABILITY_ICON[c.id] ?? (c.id.startsWith("app:") ? "mail" : "plug");

/** Run what resolves a capability: the right settings section, the tool catalogue, or a reload. */
export function runCapabilityAction(action: CapabilityAction, reload: () => void): void {
  const s = useStore.getState();
  if (action.kind === "settings") s.openAppSettings(action.section);
  else if (action.kind === "connectors") s.openModal({ kind: "connectors", catalogId: action.catalogId });
  else reload();
}

function actionLabel(c: Capability, t: (k: Key) => string): string {
  if (!c.action) return "";
  if (c.action.kind === "retry") return t("cap.action.retry");
  if (c.state === "available") return t("cap.action.manage");
  return t(c.action.kind === "connectors" ? "cap.action.tools" : "cap.action.setup");
}

/** One capability: its name, state, reason and action, as a row of a list. */
export function CapabilityRow({ cap, reload }: { cap: Capability; reload: () => void }) {
  const t = useT();
  const name = capabilityName(cap, t);
  return (
    <li className={`cap-row is-${cap.state}`}>
      <span className="cap-row-icon" aria-hidden="true"><Icon name={capabilityIcon(cap)} size={18} /></span>
      <span className="cap-row-text">
        <span className="cap-row-title"><span className="cap-row-name">{name}</span><CapabilityStateChip state={cap.state} /></span>
        <span className="cap-row-reason">{t(`cap.reason.${cap.reason}` as Key, { ...cap.params, name })}</span>
      </span>
      {cap.action && (
        <button type="button" className={`btn btn-small ${cap.state === "available" ? "btn-ghost" : ""}`} onClick={() => runCapabilityAction(cap.action!, reload)} aria-label={`${actionLabel(cap, t)} — ${name}`}>
          {actionLabel(cap, t)}
        </button>
      )}
    </li>
  );
}
