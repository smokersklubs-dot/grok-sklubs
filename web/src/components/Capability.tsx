import { t, useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { Capability, CapabilityAction, CapabilityState } from "../../../server/src/clientshared/capabilities";
import { openApp } from "../lib/workRoute";
import { Icon, type IconName } from "./Icon";

/**
 * The capability contract on screen (server/src/clientshared/capabilities.ts): a state chip (a word and an icon, never
 * the colour alone), the concrete reason, and the action that resolves it. Used wherever a feature is gated in the
 * destinations (Accueil, Applications, Connaissances, Agents and an agent's profile). Lot D: the values come from the
 * server's projection (lib/capabilities.ts); an agent's own actions open its advanced settings.
 */
export const STATE_ICON: Record<CapabilityState, IconName> = {
  available: "check", needs_setup: "wrench", not_allowed: "lock", temporarily_unavailable: "alert", not_delivered: "clock", not_supported: "info",
};
export const STATE_TONE: Record<CapabilityState, "ok" | "warn" | "danger" | "neutral" | "info"> = {
  available: "ok", needs_setup: "warn", not_allowed: "neutral", temporarily_unavailable: "danger", not_delivered: "info", not_supported: "neutral",
};

/** A status in a word and an icon, on its soft colour. Tones: ok, warn, danger, info, neutral. */
export function StatusChip({ tone, icon, children }: { tone: "ok" | "warn" | "danger" | "info" | "neutral"; icon: IconName; children: string }) {
  return <span className={`status-chip is-${tone}`}><Icon name={icon} size={13} />{children}</span>;
}

export function CapabilityStateChip({ state }: { state: CapabilityState }) {
  const t = useT();
  return <StatusChip tone={STATE_TONE[state]} icon={STATE_ICON[state]}>{t(`cap.state.${state}`)}</StatusChip>;
}

type T = (k: Key, p?: Record<string, string | number>) => string;

/** The capability's name: a built-in one by its id, a tool, an app account or a channel by its own name, an option by its row. */
export function capabilityName(c: Capability, t: T): string {
  if (c.id.startsWith("opt:")) return t(`opt.${c.id.slice(4)}` as Key);
  if (c.id === "channel:email") return t("cap.name.email");
  if (c.id.startsWith("tool:") || c.id.startsWith("app:") || c.id.startsWith("channel:")) return String(c.params?.name ?? c.id.slice(c.id.indexOf(":") + 1));
  return t(`cap.name.${c.id}` as Key);
}

export const CAPABILITY_ICON: Record<string, IconName> = {
  models: "brain", computer: "monitor", devices: "cursor", voice: "mic", telephony: "phone", push: "bell", images: "image", video: "film", network: "globe", tools: "wrench",
};
export const capabilityIcon = (c: Capability): IconName =>
  CAPABILITY_ICON[c.id] ?? (c.id.startsWith("app:") || c.id === "channel:email" ? "mail" : c.id.startsWith("channel:") ? "chat" : c.id.startsWith("opt:") ? "layers" : "plug");

/** The reason in the reader's language, its params worded (a tool family by its name). */
export function capabilityReason(c: Capability, t: T): string {
  const params: Record<string, string | number> = { ...c.params, name: capabilityName(c, t) };
  if (typeof c.params?.family === "string") params.family = t(`tools.${c.params.family}.label` as Key);
  if (typeof c.params?.dep === "string") params.dep = t(`cap.dep.${c.params.dep}` as Key);
  return t(`cap.reason.${c.reason}` as Key, params);
}

/**
 * Run what resolves a capability: the right settings section, the tool catalogue, an agent's settings tab (on `botId`,
 * else the first own agent), an app's page, or a reload.
 */
export function runCapabilityAction(action: CapabilityAction, reload: () => void, botId?: string | null): void {
  const s = useStore.getState();
  if (action.kind === "settings") {
    if (action.section === "telephony") { s.showToast(t("cap.reason.optNotDelivered")); return; }
    s.openAppSettings(action.section);
  }
  else if (action.kind === "connectors") s.openModal({ kind: "connectors", catalogId: action.catalogId });
  else if (action.kind === "app") openApp(action.app);
  else if (action.kind === "agentSettings") {
    const target = botId ?? Object.values(s.bots).find((b) => b.kind === "agent" && !b.access && b.primary)?.id ?? Object.values(s.bots).find((b) => b.kind === "agent" && !b.access)?.id;
    if (target) s.openBotSettings(target, action.tab);
  } else reload();
}

export function actionLabel(c: Capability, t: (k: Key) => string): string {
  if (!c.action) return "";
  if (c.action.kind === "retry") return t("cap.action.retry");
  if (c.action.kind === "app") return t("cap.action.open");
  if (c.state === "available") return t("cap.action.manage");
  return t(c.action.kind === "connectors" ? "cap.action.tools" : "cap.action.setup");
}

/** One capability: its name, state, reason and action, as a row of a list. */
export function CapabilityRow({ cap, reload, botId }: { cap: Capability; reload: () => void; botId?: string | null }) {
  const t = useT();
  const name = capabilityName(cap, t);
  return (
    <li className={`cap-row is-${cap.state}`}>
      <span className="cap-row-icon" aria-hidden="true"><Icon name={capabilityIcon(cap)} size={18} /></span>
      <span className="cap-row-text">
        <span className="cap-row-title"><span className="cap-row-name">{name}</span><CapabilityStateChip state={cap.state} /></span>
        <span className="cap-row-reason">{capabilityReason(cap, t)}</span>
      </span>
      {cap.action && (
        <button type="button" className={`btn btn-small ${cap.state === "available" ? "btn-ghost" : ""}`} onClick={() => runCapabilityAction(cap.action!, reload, botId)} aria-label={`${actionLabel(cap, t)} — ${name}`}>
          {actionLabel(cap, t)}
        </button>
      )}
    </li>
  );
}
