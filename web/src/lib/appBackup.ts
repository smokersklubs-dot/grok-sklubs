/**
 * Backup and restore of a creation's data (ART-10), for its owner in the Atelier. The file holds the single values
 * (window.sklubot.load/save) and the records (window.sklubot.records) of both scopes, read from the existing
 * routes. Restoring never overwrites: records that already exist are skipped (…/_import), and a value is written
 * back only while the creation has none.
 */
export const BACKUP_FORMAT = "sklubot-app-backup-1";
export const BACKUP_MAX_BYTES = 4 * 1024 * 1024;
const SCOPES = ["personal", "shared"] as const;
type Scope = typeof SCOPES[number];
type Collections = Record<string, { id: string; value: unknown }[]>;

export type AppBackup = {
  format: typeof BACKUP_FORMAT;
  exportedAt: string;
  values: Record<Scope, unknown>;
  records: Record<Scope, Collections>;
};
export type RestoreResult = { added: number; skipped: number; values: number; valuesKept: number };

/** The app's JSON request function (api.ts `api`), passed in so this file stays free of the app's state. */
export type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const page = (token: string) => "/pages/" + encodeURIComponent(token);

export async function backupApp(api: Request, token: string): Promise<AppBackup> {
  const out: AppBackup = { format: BACKUP_FORMAT, exportedAt: new Date().toISOString(), values: { personal: null, shared: null }, records: { personal: {}, shared: {} } };
  for (const scope of SCOPES) {
    out.values[scope] = (await api<{ value: unknown }>("GET", `${page(token)}/data/${scope}`)).value;
    out.records[scope] = (await api<{ collections: Collections }>("GET", `${page(token)}/records/${scope}/_export`)).collections;
  }
  return out;
}

export function backupFileName(title: string, date = new Date()) {
  const base = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "application";
  return `${base}-donnees-${date.toISOString().slice(0, 10)}.json`;
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Checks the shape of a backup file. Returns null when it is not one. */
export function parseBackup(text: string): AppBackup | null {
  let b: unknown;
  try { b = JSON.parse(text); } catch { return null; }
  if (!plain(b) || b.format !== BACKUP_FORMAT || !plain(b.values) || !plain(b.records)) return null;
  for (const scope of SCOPES) {
    const r = (b.records as Record<string, unknown>)[scope];
    if (r !== undefined && (!plain(r) || Object.values(r).some((list) => !Array.isArray(list)))) return null;
  }
  return b as AppBackup;
}

export async function restoreApp(api: Request, token: string, backup: AppBackup): Promise<RestoreResult> {
  const result: RestoreResult = { added: 0, skipped: 0, values: 0, valuesKept: 0 };
  for (const scope of SCOPES) {
    const value = backup.values[scope];
    if (value !== null && value !== undefined) {
      const now = await api<{ value: unknown; revision: number }>("GET", `${page(token)}/data/${scope}`);
      if (now.value === null) {
        await api("PUT", `${page(token)}/data/${scope}`, { value, revision: now.revision });
        result.values++;
      } else result.valuesKept++;
    }
    const collections = backup.records[scope] ?? {};
    if (Object.keys(collections).length) {
      const r = await api<{ added: number; skipped: number }>("POST", `${page(token)}/records/${scope}/_import`, { collections });
      result.added += r.added;
      result.skipped += r.skipped;
    }
  }
  return result;
}
