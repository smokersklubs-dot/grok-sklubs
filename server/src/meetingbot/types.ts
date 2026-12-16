/**
 * Spec 09 V1-020 / V1-024 — the wire types of the meeting bot's later joins and its decisions list, shared by the server
 * (meetingbot/schedule.ts, meetingbot/live.ts) and the web app (MeetingBotDialog.tsx, MeetingActions.tsx). Kept apart so
 * shared.ts does not grow: the card is the "meetingactions" member of shared.ts Card.
 */

/** One line of the running list: a decision, or an action « qui — quoi — quand » (« ? » when not said). */
export interface MeetingItem { kind: "decision" | "action"; text: string; who: string; when: string }

/** A join the owner approved for later (« à 14 h »). */
export type ScheduledStatus = "waiting" | "started" | "cancelled" | "failed";
export interface ScheduledMeeting {
  id: string; botId: string; platform: "meet" | "zoom" | "teams" | "jitsi"; url: string; title: string;
  /** When it joins (ms). */
  at: number; maxMinutes: number; allowPaid: boolean; status: ScheduledStatus; reason: string | null; createdAt: number;
}

/** One action of the end card, with who it maps to on the team (a bot of the owner, or a member who can reach the bot). */
export interface MeetingAction { text: string; who: string; when: string; botId: string | null; botName: string; memberId: string | null; memberName: string }

/**
 * The end card: the actions of the meeting, editable by the owner before anything is created. « Créer les tâches » puts
 * the kept ones on the work board (workboard.ts board.create), never armed unless the owner ticks « lancer » for the
 * bots' tasks; nothing is sent to anyone outside. Status: "pending", "created" (`taskIds`, "" for one left out), "dismissed".
 */
export interface MeetingActionsCard {
  type: "meetingactions"; sessionId: string; meeting: string; at: number; decisions: string[]; actions: MeetingAction[];
  status: "pending" | "created" | "dismissed"; taskIds?: string[]; launched?: boolean;
}
