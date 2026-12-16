/**
 * Spec 09, V1-030 (server/src/teamwatch.ts): the wire types of « Alertes de projet » — the shared bot watches the team's
 * projects and alerts the person responsible. Shared by the server and the web app (the web imports them from here).
 */
export const WATCH_DEFAULT_PER_DAY = 3;
export const WATCH_MAX_PER_DAY = 10;
/** « Plus tard »: the alert comes back after this long. */
export const WATCH_SNOOZE_MS = 24 * 3600_000;

export interface TeamWatchSettings { enabled: boolean; perDay: number }

/** What the alert is about: found on the work board (no model), or by the bot's quiet preparation pass. */
export type TeamAlertKind = "blocked_dep" | "review_wait" | "late_start" | "priority_drift" | "pass";
/** sent: waiting for the person; seen: « C'est noté »; later: « Plus tard »; not_mine: « Pas pour moi » (passed to the owner). */
export type TeamAlertStatus = "sent" | "seen" | "later" | "not_mine";
export type TeamAlertAction = "seen" | "later" | "not_mine";

/** An alert sent to the caller. */
export interface TeamAlert {
  id: string; botId: string; botName: string; kind: TeamAlertKind;
  title: string; body: string; nextAction: string;
  status: TeamAlertStatus; snoozeUntil: number | null; sentAt: number;
  /** The caller is the bot's owner: « Pas pour moi » does not apply. */
  forOwner: boolean;
}
/** What the caller's bots sent, to whom (the owner's compact view: titles only, nothing of the members' conversations). */
export interface TeamAlertSent {
  id: string; botName: string; toName: string; toOwner: boolean; kind: TeamAlertKind;
  title: string; status: TeamAlertStatus; sentAt: number;
  /** The audience check took private details out before it left. */
  trimmed: boolean;
}
export interface TeamWatchView { settings: TeamWatchSettings; canEdit: boolean; mine: TeamAlert[]; sent: TeamAlertSent[] }
