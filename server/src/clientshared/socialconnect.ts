/** A callback carries only an outcome and provider id, never a provider message or token.
 * The browser confirms its success against the authenticated account roster.
 */
type Identity = { id: string; network: string; status: string };
const active = (accounts: readonly Identity[]) => accounts.filter(a => a.status === "connected" && a.id);
export function socialConnectReturnPath(accounts: readonly Identity[] = []): string {
  const valid = active(accounts);
  const network = valid[0]?.network;
  const query = new URLSearchParams({ view: "social", tab: "accounts" });
  if (network && /^[a-z0-9_]+$/.test(network) && valid.every(a => a.network === network)) {
    query.set("connected", String(new Set(valid.map(a => a.id)).size));
    query.set("connectedNetwork", network);
  } else query.set("socialError", "connect_failed");
  return "/?" + query.toString();
}
export function socialConnectNotice(query: URLSearchParams, accounts: readonly Identity[] | null): { kind: "none" | "waiting" | "error" } | { kind: "connected"; count: number } {
  if (query.has("socialError")) return { kind: "error" };
  if (!query.has("connected") && !query.has("connectedNetwork")) return { kind: "none" };
  const expected = Number(query.get("connected"));
  const network = query.get("connectedNetwork");
  if (!network || !/^[a-z0-9_]+$/.test(network) || !Number.isSafeInteger(expected) || expected < 1) return { kind: "error" };
  if (!accounts) return { kind: "waiting" };
  const count = new Set(active(accounts).filter(a => a.network === network).map(a => a.id)).size;
  return count >= expected ? { kind: "connected", count: expected } : { kind: "error" };
}
export function clearSocialConnectQuery(query: URLSearchParams): void {
  for (const key of ["connected", "connectedNetwork", "socialError"]) query.delete(key);
}
