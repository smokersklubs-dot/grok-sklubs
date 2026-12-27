/** Presentation state from the real aggregate and individual conversation lanes.
 * A pending owner response always wins; a background running lane is never idle.
 * Pure and shared by web, desktop webview and native clients. */
export type CompanionLiveState = "idle" | "thinking" | "working" | "waiting";
type Lane = { running?: boolean; awaiting?: unknown; activity?: { kind: string } | null };
type Live = Lane & { tasks?: readonly Lane[] };
export function companionLiveState(live?: Live | null): CompanionLiveState {
  if (!live) return "idle";
  if (live.awaiting || live.tasks?.some(lane => !!lane.awaiting)) return "waiting";
  const lanes = [live, ...(live.tasks ?? [])].filter(lane => lane.running);
  if (!lanes.length) return "idle";
  // A real tool activity in any running lane means work, even if another lane is thinking.
  return lanes.some(lane => !!lane.activity && lane.activity.kind !== "thinking") ? "working" : "thinking";
}
