/**
 * Missions and Créations (docs/experience/MISSIONS-CREATIONS.md): the wire types, shared by the server and the web app
 * (web/src/types.ts re-exports them, so shared.ts does not grow).
 *
 * A conversation keeps the exchanges, a mission carries the work (who, constraints, decisions, activity), a création keeps
 * the result in immutable versions. They reference each other and the objects that already exist (messages, approvals,
 * board tasks, goals, pages, library files); nothing is copied.
 */

/** The « Mission » axis of the operational state (dossier §6). */
export const MISSION_STATUSES = ["draft", "waiting", "running", "decision", "paused", "blocked", "stopped", "done", "failed", "uncertain", "cancelled"] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];
/** Still under way: a decision asked in such a mission makes it show « décision requise ». */
export const OPEN_MISSION_STATUSES: readonly MissionStatus[] = ["draft", "waiting", "running", "decision", "paused", "blocked"];

export const CREATION_KINDS = ["document", "code", "app", "artifact", "page", "image", "video", "audio", "files", "report", "other"] as const;
export type CreationKind = (typeof CREATION_KINDS)[number];
export type CreationGroup = "all" | "pages" | "documents" | "visuals";
export const CREATION_GROUPS: Record<CreationGroup, readonly CreationKind[] | null> = {
  all: null, pages: ["page", "code", "app", "artifact"], documents: ["document", "report", "files"], visuals: ["image", "video"],
};
/** brouillon, en revue, validée, publiée. */
export const CREATION_STATUSES = ["draft", "review", "approved", "published"] as const;
export type CreationStatus = (typeof CREATION_STATUSES)[number];

export const LINK_KINDS = ["conversation", "message", "decision", "execution", "creation", "page", "file", "source", "routine"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** An exact place in a conversation: the bot, its conversation (generation), the thread (0: main chat), the message. */
export interface ConversationTarget { botId: string; generation: number; thread: number; seq: number | null }

export interface MissionConstraints {
  /** The mission's own ceiling in US dollars (null: none). Account and bot caps stay the hard limits. */
  budgetUsd: number | null;
  /** Absolute time (ms) it should be done by (null: none). */
  deadline: number | null;
  /** "ask_first": the bot asks before any outside action of this mission; "default": its usual rules. */
  approvals: "default" | "ask_first";
}

export interface WorkActor { kind: "user" | "bot" | "system"; id: string; name: string }

export interface WorkLink { id: number; kind: LinkKind; ref: string; label: string; target: ConversationTarget | null; createdAt: number }

/** A decision of the mission: an approval request, its state read live, the exact message of its card. */
export interface MissionDecision { approvalId: string; tool: string; status: string; title: string; askedAt: number; resolvedAt: number | null; target: ConversationTarget }

export interface MissionOrigin { kind: "conversation" | "routine" | "board" | "manual"; target: ConversationTarget | null; ref: string }

export interface MissionSummary {
  id: string;
  title: string;
  goal: string;
  /** As stored. */
  status: MissionStatus;
  /** What to show: "decision" while an approval waits in an open mission, else `status`. */
  state: MissionStatus;
  statusSource: "own" | "board";
  /** 0 to 100, null: unknown. */
  progress: number | null;
  progressNote: string;
  ownerId: string;
  createdBy: string;
  botId: string | null;
  helperIds: string[];
  constraints: MissionConstraints;
  origin: MissionOrigin;
  pendingDecisions: number;
  creationCount: number;
  rev: number;
  createdAt: number;
  updatedAt: number;
  endedAt: number | null;
}

export interface WorkEvent { id: number; rev: number; at: number; actor: WorkActor; kind: string; text: string; data: Record<string, unknown> }

export interface WorkAccess { canEdit: boolean; owner: boolean }

export interface MissionDetail extends MissionSummary {
  links: WorkLink[];
  decisions: MissionDecision[];
  creations: CreationSummary[];
  activity: WorkEvent[];
  access: WorkAccess;
  /** When the mission was entrusted to its responsible bot, and the conversation where it works; null while not. */
  launch: { at: number; botId: string; target: ConversationTarget } | null;
  /** Promesses prouvées: what must be true at the end, each with the proof that backs it (re-checked when read). */
  promises: MissionPromise[];
}

/** One promise of a mission: kept only while its proof still exists and belongs to the mission. */
export interface MissionPromise {
  id: number;
  text: string;
  author: "user" | "bot";
  kept: boolean;
  proof: { kind: string; ref: string; label: string; at: number | null } | null;
  createdAt: number;
}

/** A file of a version: a reference to existing storage (never a copy). `available`: still there when read. */
export interface VersionFile {
  kind: "library" | "page" | "render";
  path: string;
  name: string;
  bytes: number | null;
  digest: string | null;
  pageToken?: string;
  pageVersion?: number;
  renderId?: number;
  available?: boolean;
}

export const SOURCE_KINDS = ["url", "file", "creation", "message"] as const;
export interface CreationSource { kind: (typeof SOURCE_KINDS)[number]; ref: string; title: string }

export interface CreationVersion {
  id: string;
  creationId: string;
  n: number;
  baseVersionId: string | null;
  author: WorkActor;
  summary: string;
  files: VersionFile[];
  sources: CreationSource[];
  missionId: string | null;
  origin: ConversationTarget | null;
  createdAt: number;
}

export interface CreationCatalogue {
  creations: CreationSummary[];
  stats: { total: number; draft: number; review: number; published: number; groups?: Record<CreationGroup, number> };
  matches: number;
  offset: number;
  limit: number;
  botIds: string[];
  missionIds: string[];
}

export interface CreationSummary {
  /** Owner's chat artifact in the catalogue. Opens in its bot's existing workshop, never as a creation id. */
  workshopToken?: string;
  id: string;
  title: string;
  kind: CreationKind;
  status: CreationStatus;
  botId: string;
  missionId: string | null;
  currentVersionId: string | null;
  versionCount: number;
  /** The trajectory stage (study, build, check, ready) when it came from creation_render. */
  stage: string;
  /**
   * A file of the current version the catalogue can show as a thumbnail, with what it is: a picture or a video (library
   * file or render), a page (pinned version). Null: nothing to show (the card shows the kind's icon).
   */
  cover: (VersionFile & { media: "image" | "video" | "page" }) | null;
  rev: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreationDetail extends CreationSummary {
  /** Newest first. */
  versions: CreationVersion[];
  sources: CreationSource[];
  links: WorkLink[];
  activity: WorkEvent[];
  access: WorkAccess;
}

/** What a stable reference opens (GET /resolve?ref=…). `path`: the durable web route proposed for it. */
export interface ResolvedRef {
  ref: string;
  kind: "mission" | "creation" | "version" | "decision" | "message";
  path: string;
  conversation: ConversationTarget | null;
  missionId: string | null;
  creationId: string | null;
  versionId: string | null;
  decision?: { approvalId: string; status: string };
}

export const WORK_CHANGES = ["created", "updated", "status", "progress", "linked", "decision", "version"] as const;
export type WorkChange = (typeof WORK_CHANGES)[number];
/** The live event (GET /api/events): read it with web/src/lib/workEvents.ts. `rev`: the object's revision after the change. */
export interface WorkServerEvent { type: "work"; object: "mission" | "creation"; id: string; rev: number; change: WorkChange; versionId?: string }
