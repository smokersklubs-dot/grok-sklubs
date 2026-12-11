/** Read-only projection of the native CM07 registry. Not a hardware or admission check. */
export type SupervisorWorkers = {
  status: "available" | "unknown";
  registered: number | null;
  online: number | null;
  revoked: number | null;
  executionAuthorized: false;
};
const unknown = (): SupervisorWorkers => ({ status: "unknown", registered: null, online: null, revoked: null, executionAuthorized: false });
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 128;
export function readSupervisorWorkers(registry?: { status(): unknown }, signal?: AbortSignal): SupervisorWorkers {
  if (!registry || signal?.aborted) return unknown();
  try {
    const raw = registry.status();
    if (signal?.aborted || !raw || typeof raw !== "object" || Array.isArray(raw)) return unknown();
    const r = raw as Record<string, unknown>;
    if (!count(r.registered) || !count(r.online) || !count(r.revoked) || r.online + r.revoked > r.registered || r.executionAuthorized !== false) return unknown();
    return { status: "available", registered: r.registered, online: r.online, revoked: r.revoked, executionAuthorized: false };
  } catch { return unknown(); }
}
