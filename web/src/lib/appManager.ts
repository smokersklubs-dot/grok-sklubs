/**
 * ART-12 — the application manager (AppManager.tsx, in Créations): one row per creation that can be opened as an
 * application (`/?app=<token>`, AppMode.tsx). Three sources, all already native:
 *  - created: the person's own artifacts (GET /creations?catalogue=1&kind=artifact, rows with a workshop token);
 *  - shared: artifacts other people invited them to (GET /artifact-invitations);
 *  - installed: shortcuts the desktop app keeps for this server (window.sklubotDesktop.apps.list(), ART-08).
 * A shortcut whose creation is no longer listed stays visible (so it can be uninstalled); opening it shows the
 * existing « not available » page, because the server alone decides access.
 */
export type AppSource = "created" | "shared" | "installed";
export interface AppRow {
  token: string;
  title: string;
  source: AppSource;
  installed: boolean;
  /** Owned creations only: its agent, to open it in the Atelier. */
  botId?: string;
  /** Shared creations only: the role granted by the owner. */
  role?: string;
  at?: number;
}

export interface CreatedInput { workshopToken?: string; botId: string; title: string; updatedAt: number }
export interface SharedInput { token: string; title: string; role: string; createdAt: number }
export interface InstalledInput { id: string; title: string; installedAt: number }

const APP_TOKEN = /^[A-Za-z0-9_-]{12,64}$/;

export function appRows(created: CreatedInput[], shared: SharedInput[], installed: InstalledInput[] | null): AppRow[] {
  const local = new Map((installed ?? []).filter((a) => APP_TOKEN.test(a.id)).map((a) => [a.id, a]));
  const rows: AppRow[] = [];
  const seen = new Set<string>();
  for (const c of created) {
    const token = c.workshopToken;
    if (!token || !APP_TOKEN.test(token) || seen.has(token)) continue;
    seen.add(token);
    rows.push({ token, title: c.title, source: "created", installed: local.has(token), botId: c.botId, at: c.updatedAt });
  }
  for (const s of shared) {
    if (!APP_TOKEN.test(s.token) || seen.has(s.token)) continue;
    seen.add(s.token);
    rows.push({ token: s.token, title: s.title, source: "shared", installed: local.has(s.token), role: s.role, at: s.createdAt });
  }
  for (const a of local.values()) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    rows.push({ token: a.id, title: a.title, source: "installed", installed: true, at: a.installedAt });
  }
  return rows;
}

/** Rows shown under a tab: « installed » lists every installed row, whatever its origin. */
export function appTab(rows: AppRow[], tab: AppSource): AppRow[] {
  return tab === "installed" ? rows.filter((r) => r.installed) : rows.filter((r) => r.source === tab);
}

export const appUrl = (token: string) => `/?app=${encodeURIComponent(token)}`;


/** The app-mode iframe may only reuse a server response for the active account and page. */
export function scopedAppState<T extends { kind: "loading" } | { kind: "ready" | "missing"; account: string; token: string }>(
  state: T, account: string | undefined, token: string,
): T | { kind: "loading" } {
  return account && state.kind !== "loading" && state.account === account && state.token === token ? state : { kind: "loading" };
}
