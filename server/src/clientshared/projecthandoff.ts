/** Pointer to an existing studio project, never a copy or permission to execute it. */
export const PROJECT_STUDIOS = ["social", "workflow", "design", "video", "artifact", "developer"] as const;
export type ProjectStudio = (typeof PROJECT_STUDIOS)[number];
export type ProjectVersion = { kind: "revision"; value: number } | { kind: "version"; id: string };
export interface ProjectHandoff {
  studio: ProjectStudio;
  ownerId: string;
  projectId: string;
  version: ProjectVersion;
}
export interface ProjectHandoffCard { type: "project_handoff"; project: ProjectHandoff }
const validId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);

export function projectHandoffCard(project: ProjectHandoff): ProjectHandoffCard | null {
  if (!project || !PROJECT_STUDIOS.includes(project.studio) || !validId(project.ownerId) || !validId(project.projectId)) return null;
  const v = project.version;
  if (!v || (v.kind !== "revision" && v.kind !== "version")) return null;
  if (v.kind === "revision" && (!Number.isSafeInteger(v.value) || v.value < 1)) return null;
  if (v.kind === "version" && !validId(v.id)) return null;
  return { type: "project_handoff", project: { studio: project.studio, ownerId: project.ownerId, projectId: project.projectId,
    version: v.kind === "revision" ? { kind: "revision", value: v.value } : { kind: "version", id: v.id } } };
}

/** A receiver must recheck the active account and the exact version, not infer authority from a chat card. */
export function matchesHandoffRevision(project: ProjectHandoff, owner: string | undefined, saved: { id: string; revision: number }): boolean {
  return !!projectHandoffCard(project) && project.ownerId === owner && project.projectId === saved.id &&
    project.version.kind === "revision" && project.version.value === saved.revision;
}
