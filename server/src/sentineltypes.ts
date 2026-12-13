import type { SubscriptionLimitView } from "./shared.js";

// ── "Sentinelle" / page Surveillance (sentinel/) ─────────────────────────────────────────────────────────────────
export const SENTINEL_SEVERITIES = ["info", "warn", "critical"] as const;
export type SentinelSeverity = (typeof SENTINEL_SEVERITIES)[number];
/** open: first seen; ongoing: seen again; acknowledged: an operator said they know (still active); resolved: quiet since. */
export type SentinelState = "open" | "ongoing" | "acknowledged" | "resolved";
/** What "Ouvrir" opens: a settings section, a bot or its settings (only the viewer's own bots), or the health checks. */
export type SentinelLink =
  | { kind: "settings"; section: "account" | "connectors" | "usage" | "models" | "admin" | "notifications" }
  | { kind: "bot"; botId: string }
  | { kind: "botSettings"; botId: string; tab: "general" | "routines" }
  | { kind: "health" };
export interface SentinelIncidentView {
  id: string; fingerprint: string; kind: string; severity: SentinelSeverity; state: SentinelState;
  /** In the viewer's language. */
  title: string; explanation: string; fix: string;
  count: number; peak: number; seen: number; firstAt: number; lastAt: number; resolvedAt: number | null;
  ackedAt: number | null; ackedBy: string | null;
  /** The measure per hour over the last 24 hours (oldest first, 24 values). */
  sparkline: number[];
  link: SentinelLink | null;
  /** The account it concerns (its e-mail), when it is not the viewer's own. */
  account: string | null;
}
export interface SentinelDetectorRun { name: string; ok: boolean; ms: number; skipped?: boolean; error?: string }
export interface SentinelScanInfo { at: number; durationMs: number; detectors: SentinelDetectorRun[]; opened: number; resolved: number }
/** The /api/health/deep checks, as the page shows them (monitor.ts). */
export interface SentinelHealth { status: "ok" | "degraded" | "down"; code: string; at: number; checks: { name: string; state: "ok" | "degraded" | "down" | "off" | "unknown"; code: string; detail?: Record<string, unknown> }[] }
export interface SentinelOverview {
  incidents: SentinelIncidentView[];
  /** Resolved incidents, the most recent first. */
  history: SentinelIncidentView[];
  health: SentinelHealth | null;
  counts: Record<SentinelSeverity, number>;
  lastScan: SentinelScanInfo | null;
  nextScanAt: number | null;
  everyMin: number;
  /** Subscriptions at their usage limit now, on every account (agent/sublimit.ts). */
  limits?: SubscriptionLimitView[];
}
export interface SentinelQuiet { enabled: boolean; start: string; end: string }
export interface SentinelSettings {
  push: boolean; email: boolean; minSeverity: SentinelSeverity; digest: boolean; digestHour: number; quiet: SentinelQuiet; timezone: string;
}
export interface SentinelSettingsView { settings: SentinelSettings; mailConfigured: boolean; pushDevices: number; email: string }
