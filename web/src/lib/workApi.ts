/**
 * Missions and Créations — the typed client of the server's routes (server/src/missionroutes.ts,
 * docs/experience/MISSIONS-CREATIONS.md §3–4). No screen here: lot B-UI builds the views on these functions.
 * A 409 (`revision_conflict`, `version_conflict`) carries the latest state: read it with `conflictOf(err)`.
 */
import { api, ApiError, enc } from "../api";
import type {
  CreationCatalogue, CreationDetail, CreationGroup, CreationKind, CreationSource, CreationStatus, CreationSummary, CreationVersion, LinkKind, MissionConstraints,
  MissionDetail, MissionStatus, MissionSummary, ResolvedRef, WorkEvent,
} from "../../../server/src/missiontypes";

const query = (params: Record<string, string | number | boolean | undefined | null>) => {
  const parts = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false).map(([k, v]) => `${enc(k)}=${enc(v === true ? "1" : String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
};

// ── Missions ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `conversation`: "<bot>:<generation>", the missions linked to that conversation (the chip in its header). */
export interface MissionListFilter { status?: MissionStatus; botId?: string; open?: boolean; limit?: number; conversation?: string }
export const listMissions = async (f: MissionListFilter = {}) => (await api<{ missions: MissionSummary[] }>("GET", `/missions${query({ ...f })}`)).missions;
export const getMission = async (id: string) => (await api<{ mission: MissionDetail }>("GET", `/missions/${enc(id)}`)).mission;

export interface NewMissionInput {
  title: string; goal?: string; botId: string; helpers?: string[]; status?: MissionStatus; constraints?: Partial<MissionConstraints> & { deadline?: number | string | null };
  /** « Créer une mission depuis ce message ». */
  origin?: { botId: string; seq: number; generation?: number };
}
export const createMission = async (input: NewMissionInput) => (await api<{ mission: MissionDetail }>("POST", "/missions", input)).mission;

export interface MissionPatchInput {
  title?: string; goal?: string; status?: MissionStatus; progress?: number | null; progressNote?: string; botId?: string; helpers?: string[];
  constraints?: Partial<MissionConstraints> & { deadline?: number | string | null };
  /** The revision the view shows: a newer one on the server → 409 with the latest. */
  expectedRev?: number;
}
export const updateMission = async (id: string, patch: MissionPatchInput) => (await api<{ mission: MissionDetail }>("PATCH", `/missions/${enc(id)}`, patch)).mission;
export const addMissionLink = async (id: string, link: { kind: LinkKind; ref: string; label?: string }) => (await api<{ mission: MissionDetail }>("POST", `/missions/${enc(id)}/links`, link)).mission;
export const removeMissionLink = async (id: string, linkId: number) => (await api<{ mission: MissionDetail }>("DELETE", `/missions/${enc(id)}/links/${linkId}`)).mission;
export const addMissionPromise = async (id: string, text: string) => (await api<{ mission: MissionDetail }>("POST", `/missions/${enc(id)}/promises`, { text })).mission;
export const removeMissionPromise = async (id: string, promiseId: number) => (await api<{ mission: MissionDetail }>("DELETE", `/missions/${enc(id)}/promises/${promiseId}`)).mission;
export const missionActivity = async (id: string, before?: number, limit?: number) => (await api<{ events: WorkEvent[] }>("GET", `/missions/${enc(id)}/activity${query({ before, limit })}`)).events;

// ── Créations ────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface CreationListFilter { missionId?: string; botId?: string; kind?: CreationKind; status?: CreationStatus; q?: string; limit?: number }
export const listCreations = async (f: CreationListFilter = {}) => (await api<{ creations: CreationSummary[] }>("GET", `/creations${query({ ...f })}`)).creations;
export const listCreationCatalogue = (f: CreationListFilter & { period: string; offset: number; group?: CreationGroup }, account?: string) =>
  api<CreationCatalogue>("GET", `/creations${query({ ...f, catalogue: true })}`, undefined, undefined, account);
export const getCreation = async (id: string) => (await api<{ creation: CreationDetail }>("GET", `/creations/${enc(id)}`)).creation;
export const createCreation = async (input: { botId: string; title: string; kind?: CreationKind; status?: CreationStatus; missionId?: string }) => (await api<{ creation: CreationDetail }>("POST", "/creations", input)).creation;
export const updateCreation = async (id: string, patch: { title?: string; kind?: CreationKind; status?: CreationStatus; missionId?: string | null; expectedRev?: number }) =>
  (await api<{ creation: CreationDetail }>("PATCH", `/creations/${enc(id)}`, patch)).creation;

export interface NewVersionInput { baseVersionId: string | null; summary?: string; files: Array<string | { path: string }>; sources?: CreationSource[] }
export const saveCreationVersion = (id: string, input: NewVersionInput) => api<{ version: CreationVersion; creation: CreationDetail }>("POST", `/creations/${enc(id)}/versions`, input);
export const getCreationVersion = async (id: string, versionId: string) => (await api<{ version: CreationVersion }>("GET", `/creations/${enc(id)}/versions/${enc(versionId)}`)).version;
export const restoreCreationVersion = (id: string, versionId: string, baseVersionId: string | null) =>
  api<{ version: CreationVersion; creation: CreationDetail }>("POST", `/creations/${enc(id)}/versions/${enc(versionId)}/restore`, { baseVersionId });

// ── Stable links ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** `mission:<id>`, `creation:<id>`, `version:<id>`, `decision:<approval id>`, `message:<bot>:<generation>:<seq>`. */
export const resolveRef = (ref: string, expectedAccount?: string) => api<ResolvedRef>("GET", `/resolve${query({ ref })}`, undefined, undefined, expectedAccount);

/** The latest state a 409 carried (null for any other error). */
export function conflictOf(err: unknown): { code: "revision_conflict"; mission?: MissionDetail; creation?: CreationDetail } | { code: "version_conflict"; latest: CreationVersion | null } | null {
  if (!(err instanceof ApiError) || err.status !== 409 || !err.details || typeof err.details !== "object") return null;
  const d = err.details as { code?: unknown };
  return d.code === "revision_conflict" || d.code === "version_conflict" ? (err.details as never) : null;
}
