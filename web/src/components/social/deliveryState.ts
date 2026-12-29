/** A provider receipt means it accepted a submission; only explicit live status means publication confirmed. */
interface State { status: string; remoteStatus: string | null }
export const confirmedPublication = (d: State) => d.status === "published" && d.remoteStatus === "published";
export function deliveryDisplay(d: State): string {
  if (d.status !== "published" || confirmedPublication(d)) return d.status;
  if (d.remoteStatus === "failed") return "failed";
  if (d.remoteStatus === "deleted") return "remote_deleted";
  if (d.remoteStatus === "processing" || d.remoteStatus === "scheduled") return "remote_pending";
  return "remote_unknown";
}
export function postDisplay(p: { status: string; deliveries: State[] }): string {
  if (p.status !== "published" && p.status !== "partial") return p.status;
  if (p.deliveries.length && p.deliveries.every(confirmedPublication)) return "published";
  if (p.deliveries.some(confirmedPublication)) return "partial";
  const states = p.deliveries.map(deliveryDisplay);
  return states.length && states.every(s => s === "remote_deleted") ? "remote_deleted" : states.includes("failed") ? "failed" : states.includes("remote_pending") ? "remote_pending" : "remote_unknown";
}
