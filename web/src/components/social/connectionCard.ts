import type { Account, NetworkInfo, Overview } from "./socialApi";

type Network = Pick<NetworkInfo, "id" | "auth" | "appConfigured">;
export function connectionCard(n: Network, overview: Pick<Overview, "accounts" | "remoteEnabled">) {
  const accounts = overview.accounts.filter(a => a.network === n.id && a.status !== "revoked");
  const active = accounts.filter(a => a.status === "connected").length;
  const needsReauth = accounts.some(a => a.status === "needs_reauth");
  const ready = overview.remoteEnabled && n.appConfigured;
  return { accounts, active, needsReauth, ready, directOAuth: ready && n.auth === "oauth2" };
}

export type ConnectionState = "local" | "unavailable" | "reauth" | "connected" | "ready";
/** One honest status. Historical connected accounts do not imply the server can connect now. */
export function connectionState(n: Network, overview: Pick<Overview, "accounts" | "remoteEnabled">): ConnectionState {
  if (!overview.remoteEnabled) return "local";
  const card = connectionCard(n, overview);
  if (!card.ready) return "unavailable";
  if (card.needsReauth) return "reauth";
  return card.active ? "connected" : "ready";
}

type Response = { url?: string; accounts?: Account[] };
type ConnectApi = <T>(method: string, path: string, body?: unknown) => Promise<T>;
export async function connectAccount(n: Network, remoteEnabled: boolean, owner: string | undefined, currentOwner: () => string | undefined, api: ConnectApi, fields: Record<string, string>, navigate: (url: string) => void): Promise<{ kind: "obsolete" | "redirect" } | { kind: "connected"; count: number }> {
  if (!owner || currentOwner() !== owner) return { kind: "obsolete" };
  if (!remoteEnabled || !n.appConfigured) throw new Error("Connection unavailable");
  const oauth = n.auth === "oauth2";
  const result = await api<Response>("POST", "/social/connect/" + encodeURIComponent(n.id), oauth ? {} : fields);
  if (currentOwner() !== owner) return { kind: "obsolete" };
  if (oauth) {
    if (!result.url) throw new Error("Connection unavailable");
    const address = new URL(result.url);
    if (address.protocol !== "https:" || address.username || address.password) throw new Error("Connection unavailable");
    navigate(address.href);
    return { kind: "redirect" };
  }
  const unique = new Set((result.accounts ?? []).filter(a => a.network === n.id && a.status === "connected" && a.id).map(a => a.id));
  if (!unique.size) throw new Error("Connection unavailable");
  return { kind: "connected", count: unique.size };
}
