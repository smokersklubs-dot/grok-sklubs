/**
 * Spec 09, V1-034 / V1-032 / V1-033 (server/src/teambrief.ts, teamfollowup.ts, teamask.ts): the wire types of a
 * workspace's « fiche objectifs et priorités », its follow-ups of unfinished work, and the questions a shared bot asks a
 * named person of the team. Shared by the server and the web app (the web imports them from here: shared.ts stays as is).
 */
export const BRIEF_MAX_CHARS = 6000;
export const BRIEF_VERSIONS_KEPT = 20;
export const FOLLOWUP_DEFAULT_DAYS = 3;
export const FOLLOWUP_MAX_DAYS = 30;

export interface TeamBriefVersion { version: number; at: number; authorName: string; chars: number }
export interface FollowUpSettings { enabled: boolean; days: number }
export interface TeamBriefView {
  workspaceId: string;
  /** The current text ("" when nobody wrote it yet). */
  text: string;
  /** 0: never written. */
  version: number;
  updatedAt: number | null;
  updatedByName: string;
  /** The workspace's owner and admins write it; every member reads it. */
  canEdit: boolean;
  maxChars: number;
  /** Newest first, the last BRIEF_VERSIONS_KEPT. */
  versions: TeamBriefVersion[];
  followUp: FollowUpSettings;
}
export interface TeamBriefSaved { brief: TeamBriefView; masked: number }

/** A started task of the caller, done by one of their bots shared here, and who gets its reminder. */
export interface FollowedTask { taskId: string; title: string; state: string; botName: string; lastActivityAt: number; assigneeId: string | null; assigneeName: string }

export type TeamQuestionStatus = "pending" | "answered" | "gone";
export interface TeamQuestion {
  id: string; botId: string; botName: string; question: string; options: string[]; context: string;
  status: TeamQuestionStatus; answer: string; createdAt: number; answeredAt: number | null;
}
