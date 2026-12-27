import type { CreationDetail, CreationVersion, MissionDetail, MissionSummary } from "../../../server/src/missiontypes";
import type { ApiClient } from "../api/client";

/** Reads use the API's authenticated account, including server-authorized shared missions. */
export type WorkScope = { client: ApiClient; origin: string; owner: string };
export type WorkState = { client: ApiClient | null; origin: string | null; user: { id: string } | null; boot: string };
export function workScope(state: WorkState): WorkScope | null {
  return state.boot === "ready" && state.client && state.origin && state.user
    ? { client: state.client, origin: state.origin, owner: state.user.id } : null;
}
export function sameWorkScope(scope: WorkScope | null, state: WorkState): boolean {
  return Boolean(scope && state.boot === "ready" && state.client === scope.client && state.origin === scope.origin && state.user?.id === scope.owner);
}
class ObsoleteWorkRead extends Error {}
export function obsoleteWorkRead(error: unknown): boolean { return error instanceof ObsoleteWorkRead; }

function idSegment(id: string): string {
  if (!id || id === "." || id === ".." || id.includes("/") || id.includes("\\") || /[\x00-\x1f]/.test(id)) throw new Error("Invalid work identifier");
  return encodeURIComponent(id);
}
export function nativeWorkReader(scope: WorkScope, current: () => WorkState) {
  function confirm() { if (!sameWorkScope(scope, current())) throw new ObsoleteWorkRead(); }
  async function get<T>(path: string): Promise<T> {
    confirm();
    try { const data = await scope.client.get<T>(path); confirm(); return data; }
    catch (error) { confirm(); throw error; }
  }
  return {
    async missions(): Promise<MissionSummary[]> {
      return (await get<{ missions: MissionSummary[] }>("/missions")).missions;
    },
    async mission(id: string): Promise<MissionDetail> {
      const { mission } = await get<{ mission: MissionDetail }>(`/missions/${idSegment(id)}`);
      if (mission.id !== id) throw new Error("Unexpected mission identifier");
      return mission;
    },
    async creation(id: string): Promise<CreationDetail> {
      const { creation } = await get<{ creation: CreationDetail }>(`/creations/${idSegment(id)}`);
      if (creation.id !== id) throw new Error("Unexpected creation identifier");
      return creation;
    },
    async version(creationId: string, versionId: string): Promise<CreationVersion> {
      const { version } = await get<{ version: CreationVersion }>(`/creations/${idSegment(creationId)}/versions/${idSegment(versionId)}`);
      if (version.id !== versionId || version.creationId !== creationId) throw new Error("Unexpected version identifier");
      return version;
    },
  };
}
