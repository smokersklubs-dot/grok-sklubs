/**
 * Missions and Créations on screen (docs/experience/MISSIONS-CREATIONS.md, dossier §4 and §6): the word and icon of each
 * operational state (never the companion's mood), the order of the list (what needs the person first), the filters of
 * the list and of the catalogue, the conflict rule of an edit (reapply what the person changed on the latest revision),
 * and the addresses of a version's files for the existing viewers. Nothing is invented: an unknown progress stays unknown.
 *
 * Pure (types only): tested by web/scripts/missions-ui.test.mjs.
 */
import type { CreationKind, CreationStatus, CreationSummary, MissionConstraints, MissionDetail, MissionStatus, MissionSummary, VersionFile } from "../types";

export type Tone = "ok" | "warn" | "danger" | "info" | "neutral";
/** Icon names of components/Icon.tsx (kept as strings here so this file stays pure). */
type IconId = "clock" | "play" | "hand" | "pause" | "alert" | "stop" | "check" | "close" | "help" | "edit" | "file" | "terminal" | "layers" | "globe" | "image" | "film" | "music" | "folder" | "chart" | "more" | "eye" | "star" | "send";

/** Each state of the « Mission » axis: its icon and its tone (the word is `mission.status.<state>` in the dictionaries). */
export const MISSION_STATE: Record<MissionStatus, { icon: IconId; tone: Tone }> = {
  draft: { icon: "edit", tone: "neutral" },
  waiting: { icon: "clock", tone: "neutral" },
  running: { icon: "play", tone: "info" },
  decision: { icon: "hand", tone: "warn" },
  paused: { icon: "pause", tone: "neutral" },
  blocked: { icon: "alert", tone: "danger" },
  stopped: { icon: "stop", tone: "neutral" },
  done: { icon: "check", tone: "ok" },
  failed: { icon: "close", tone: "danger" },
  uncertain: { icon: "help", tone: "warn" },
  cancelled: { icon: "close", tone: "neutral" },
};

/** The list's order: what waits for the person first, then what is stuck, then what moves, then what is over. */
const STATE_RANK: Record<MissionStatus, number> = { decision: 0, blocked: 1, uncertain: 2, running: 3, waiting: 4, paused: 5, draft: 6, failed: 7, stopped: 8, done: 9, cancelled: 10 };

export function sortMissions<T extends Pick<MissionSummary, "state" | "updatedAt">>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || b.updatedAt - a.updatedAt);
}

/** The groups of the status filter. */
export const MISSION_GROUPS = ["open", "decision", "done", "ended", "all"] as const;
export type MissionGroup = (typeof MISSION_GROUPS)[number];
const OPEN: readonly MissionStatus[] = ["draft", "waiting", "running", "decision", "paused", "blocked"];
const ENDED: readonly MissionStatus[] = ["stopped", "failed", "uncertain", "cancelled"];
export function inGroup(m: Pick<MissionSummary, "state" | "status">, g: MissionGroup): boolean {
  if (g === "all") return true;
  if (g === "decision") return m.state === "decision";
  if (g === "done") return m.status === "done";
  if (g === "ended") return ENDED.includes(m.status);
  return OPEN.includes(m.status);
}

export const MISSION_ORIGINS = ["conversation", "routine", "board", "manual"] as const;
export type MissionOriginKind = (typeof MISSION_ORIGINS)[number];

export interface MissionFilter { group: MissionGroup; botId: string | null; origin: MissionOriginKind | null; q: string }
export const NO_MISSION_FILTER: MissionFilter = { group: "open", botId: null, origin: null, q: "" };

/** Lower case without accents, for a search that finds « créer » with « creer ». */
export const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The missions the filters keep, in the list's order. A bot matches as responsible or as a helper. */
export function filterMissions<T extends MissionSummary>(list: readonly T[], f: MissionFilter): T[] {
  const needle = fold(f.q.trim());
  return sortMissions(list.filter((m) => inGroup(m, f.group)
    && (!f.botId || m.botId === f.botId || m.helperIds.includes(f.botId))
    && (!f.origin || m.origin.kind === f.origin)
    && (!needle || fold(`${m.title} ${m.goal}`).includes(needle))));
}

/** Counts per group (the filter's numbers). */
export function groupCounts(list: readonly MissionSummary[]): Record<MissionGroup, number> {
  return Object.fromEntries(MISSION_GROUPS.map((g) => [g, list.filter((m) => inGroup(m, g)).length])) as Record<MissionGroup, number>;
}

/** The deadline as the card says it: none, still ahead, or past while the mission is open (in the person's words). */
export function deadlineState(m: Pick<MissionSummary, "constraints" | "status">, now: number): "none" | "ahead" | "late" {
  const d = m.constraints.deadline;
  if (d == null) return "none";
  return d < now && OPEN.includes(m.status) ? "late" : "ahead";
}

/** A progress the bar can show (0–100), or null when nobody said: never a made-up number. */
export const progressOf = (m: Pick<MissionSummary, "progress">): number | null => (typeof m.progress === "number" && Number.isFinite(m.progress) ? Math.max(0, Math.min(100, Math.round(m.progress))) : null);

// ── Editing with a revision ───────────────────────────────────────────────────────────────────────────────────────────
/** The fields of a mission the page edits. */
export interface MissionDraft { title: string; goal: string; status: MissionStatus; budgetUsd: number | null; deadline: number | null; approvals: MissionConstraints["approvals"] }
export const draftOf = (m: MissionSummary): MissionDraft => ({ title: m.title, goal: m.goal, status: m.status, budgetUsd: m.constraints.budgetUsd, deadline: m.constraints.deadline, approvals: m.constraints.approvals });
const KEYS: (keyof MissionDraft)[] = ["title", "goal", "status", "budgetUsd", "deadline", "approvals"];

/** What the person changed from the revision they started on. */
export function changedFields(base: MissionDraft, draft: MissionDraft): (keyof MissionDraft)[] {
  return KEYS.filter((k) => base[k] !== draft[k]);
}

/**
 * After a 409: the person's changes put back on the latest revision. `clashes` are the fields someone else also changed
 * (the page shows both values and lets the person choose); `draft` is the latest with the person's changes applied.
 */
export function reapply(base: MissionDraft, draft: MissionDraft, latest: MissionDraft): { draft: MissionDraft; clashes: (keyof MissionDraft)[] } {
  const mine = changedFields(base, draft);
  const clashes = mine.filter((k) => latest[k] !== base[k] && latest[k] !== draft[k]);
  const next = { ...latest } as Record<keyof MissionDraft, unknown>;
  for (const k of mine) next[k] = draft[k];
  return { draft: next as unknown as MissionDraft, clashes };
}

/** The PATCH body for the fields changed, with the revision they were made on. */
export function patchOf(base: MissionDraft, draft: MissionDraft, rev: number): Record<string, unknown> {
  const out: Record<string, unknown> = { expectedRev: rev };
  const changed = changedFields(base, draft);
  if (changed.includes("title")) out.title = draft.title.trim();
  if (changed.includes("goal")) out.goal = draft.goal;
  if (changed.includes("status")) out.status = draft.status;
  if (changed.some((k) => k === "budgetUsd" || k === "deadline" || k === "approvals")) out.constraints = { budgetUsd: draft.budgetUsd, deadline: draft.deadline, approvals: draft.approvals };
  return out;
}

/** Decisions of a mission: the ones waiting first, then the answered ones, newest first. */
export function orderDecisions(d: MissionDetail["decisions"]): MissionDetail["decisions"] {
  return [...d].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.askedAt - a.askedAt);
}

// ── Créations ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const CREATION_KIND_ICON: Record<CreationKind, IconId> = {
  document: "file", code: "terminal", app: "layers", artifact: "layers", page: "globe", image: "image", video: "film", audio: "music", files: "folder", report: "chart", other: "more",
};
export const CREATION_STATE: Record<CreationStatus, { icon: IconId; tone: Tone }> = {
  draft: { icon: "edit", tone: "neutral" }, review: { icon: "eye", tone: "warn" }, approved: { icon: "check", tone: "ok" }, published: { icon: "send", tone: "info" },
};

export const PERIODS = ["all", "day", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];
const PERIOD_MS: Record<Period, number> = { all: Infinity, day: 86_400_000, week: 7 * 86_400_000, month: 31 * 86_400_000 };

export interface CreationFilter { missionId: string | null; botId: string | null; kind: CreationKind | null; status: CreationStatus | null; period: Period; q: string }
export const NO_CREATION_FILTER: CreationFilter = { missionId: null, botId: null, kind: null, status: null, period: "all", q: "" };

/** The créations the filters keep, the latest change first. `missionId` "none": those without a mission. */
export function filterCreations<T extends CreationSummary>(list: readonly T[], f: CreationFilter, now: number): T[] {
  const needle = fold(f.q.trim());
  return list.filter((c) => (!f.missionId || (f.missionId === "none" ? !c.missionId : c.missionId === f.missionId))
    && (!f.botId || c.botId === f.botId) && (!f.kind || c.kind === f.kind) && (!f.status || c.status === f.status)
    && now - c.updatedAt <= PERIOD_MS[f.period] && (!needle || fold(c.title).includes(needle)))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** How many filters are set (the « Effacer les filtres » button). */
export const activeFilters = (f: CreationFilter | MissionFilter): number =>
  Object.entries(f).filter(([k, v]) => k !== "q" && v !== null && v !== "all" && v !== "open").length + (f.q.trim() ? 1 : 0);

// ── A version's files, for the viewers that already exist ─────────────────────────────────────────────────────────────
const enc = encodeURIComponent;
/** The dev gallery shows sample files (web/public) instead of asking the server (dev/workFixtures.ts). Never set in the app. */
let galleryFiles: ((f: VersionFile) => string | null) | null = null;
export const setGalleryFileSource = (fn: ((f: VersionFile) => string | null) | null): void => { galleryFiles = fn; };
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
const AUDIO = /\.(mp3|wav|ogg|m4a|opus)$/i;
const TEXT = /\.(md|markdown|txt|csv|json|html?|css|js|jsx|ts|tsx|py|sh|ya?ml|xml|svg)$/i;

/** How a file is shown: a picture, a video, a sound, a page in its sandbox, text, or only a download. */
export function fileShape(f: Pick<VersionFile, "kind" | "path" | "name">, renderKind?: string): "image" | "video" | "audio" | "page" | "text" | "download" {
  if (f.kind === "page") return "page";
  const name = f.kind === "render" ? f.name || f.path : f.path;
  if (f.kind === "render" && (renderKind === "image" || renderKind === "video" || renderKind === "page")) return renderKind;
  if (IMAGE.test(name)) return "image";
  if (VIDEO.test(name)) return "video";
  if (AUDIO.test(name)) return "audio";
  if (f.kind === "library" && TEXT.test(name)) return "text";
  return "download";
}

/**
 * Where a version's file is read: a library file through the library's view route (pictures, videos and sounds inline,
 * anything else a download), a pinned page version through its sandboxed preview, a render through the trajectory's
 * owner-only route. Null: no address (a page without its pinned version).
 */
export function fileSource(botId: string, creationId: string, f: VersionFile): string | null {
  if (galleryFiles) return galleryFiles(f);
  if (f.kind === "page") return f.pageToken && f.pageVersion != null ? `/api/pages/${enc(f.pageToken)}/versions/${f.pageVersion}/view` : null;
  if (f.kind === "render") return f.renderId != null ? `/api/bots/${enc(botId)}/creations/${enc(creationId)}/renders/${f.renderId}` : null;
  return `/api/bots/${enc(botId)}/files/view?path=${enc(f.path)}`;
}
export const fileDownload = (botId: string, f: VersionFile): string | null => (f.kind === "library" ? `/api/bots/${enc(botId)}/files/download?path=${enc(f.path)}` : null);
export const fileText = (botId: string, f: VersionFile): string | null => (f.kind === "library" ? `/api/bots/${enc(botId)}/files/text?path=${enc(f.path)}` : null);
