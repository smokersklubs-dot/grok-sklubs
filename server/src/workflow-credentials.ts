/**
 * Workflow credentials: secrets used by the « Appel à un service » (HTTP) block.
 *
 * - Stored sealed with the data key (datakey.ts), owner-scoped, never sent back to any client after creation.
 * - Each credential is bound to ONE host: the runner adds it only to requests for that exact host (https), so a
 *   workflow cannot send a key to another site, even after a redirect (redirects are not followed by the runner).
 * - Placed in a header chosen at creation (Authorization by default, with an optional prefix such as « Bearer »).
 * - Run logs never contain the secret: the runner masks it in everything it keeps.
 */
import { q } from "./db.js";
import { DataKeyError, sealValue, unsealValue } from "./datakey.js";
import { newId, now } from "./store.js";

q.run(`CREATE TABLE IF NOT EXISTS workflow_credentials (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, host TEXT NOT NULL, header TEXT NOT NULL, prefix TEXT NOT NULL DEFAULT '',
 secret_enc TEXT NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER)`);
try { q.run("ALTER TABLE workflow_credentials ADD COLUMN location TEXT NOT NULL DEFAULT 'header'"); } catch { /* already there */ }
q.run("CREATE INDEX IF NOT EXISTS workflow_credentials_owner ON workflow_credentials(owner_id)");

export const MAX_WORKFLOW_CREDENTIALS = 50;
export class WorkflowCredentialError extends Error { constructor(public status: 400 | 404 | 409, message: string) { super(message); } }
export interface WorkflowCredentialView { location: "header" | "query"; id: string; name: string; host: string; header: string; prefix: string; createdAt: number; lastUsedAt: number | null }
export interface WorkflowCredentialSecret { location: "header" | "query"; id: string; host: string; header: string; value: string; /** Other forms of the secret that must be masked too (the raw « utilisateur:mot de passe » and the password). */ also?: string[] }

const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const HEADER = /^[A-Za-z0-9-]{1,60}$/;
/** Headers a credential may not take: they belong to the transport, not to an API key. */
const RESERVED = new Set(["host", "content-length", "content-type", "transfer-encoding", "connection", "cookie", "set-cookie", "upgrade", "te", "trailer", "proxy-authorization"]);

export function cleanCredentialHost(raw: unknown): string {
  const host = String(raw ?? "").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/.*$/, "");
  if (!HOST.test(host)) throw new WorkflowCredentialError(400, "Indique seulement le nom du site, par exemple api.example.com.");
  return host;
}

type Row = { location?: string; id: string; owner_id: string; name: string; host: string; header: string; prefix: string; secret_enc: string; created_at: number; last_used_at: number | null };
const view = (r: Row): WorkflowCredentialView => ({ location: r.location === "query" ? "query" : "header", id: r.id, name: r.name, host: r.host, header: r.header, prefix: r.prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at ?? null });

function sealSecret(secret: string): string {
  try { return sealValue(secret); }
  catch (e) { if (e instanceof DataKeyError) throw new WorkflowCredentialError(409, "Le serveur n'a pas de clé de chiffrement : impossible de ranger une clé en sécurité."); throw e; }
}
export const workflowCredentials = {
  list: (ownerId: string): WorkflowCredentialView[] => q.all<Row>("SELECT * FROM workflow_credentials WHERE owner_id = ? ORDER BY created_at", ownerId).map(view),
  create(ownerId: string, o: { location?: unknown; name?: unknown; host?: unknown; header?: unknown; prefix?: unknown; secret?: unknown }): WorkflowCredentialView {
    const name = String(o.name ?? "").trim();
    if (!name || name.length > 80) throw new WorkflowCredentialError(400, "Donne un nom à la clé (80 caractères au plus).");
    const host = cleanCredentialHost(o.host);
    const header = String(o.header ?? "Authorization").trim() || "Authorization";
    const location = o.location === "query" ? "query" : "header";
    if (o.location !== undefined && o.location !== "header" && o.location !== "query") throw new WorkflowCredentialError(400, "La clé part dans un en-tête ou dans l'adresse (paramètre).");
    if (location === "header" && (!HEADER.test(header) || RESERVED.has(header.toLowerCase()))) throw new WorkflowCredentialError(400, "Cet en-tête ne peut pas porter une clé.");
    if (location === "query" && !/^[A-Za-z][A-Za-z0-9_.-]{0,39}$/.test(String(o.header ?? ""))) throw new WorkflowCredentialError(400, "Donne le nom du paramètre de l'adresse (lettres, chiffres, _ . -, 40 caractères au plus).");
    const prefix = String(o.prefix ?? "").trim();
    if (location === "query" && prefix) throw new WorkflowCredentialError(400, "Une clé placée dans l'adresse n'a pas de préfixe.");
    if (prefix.length > 20 || /[\r\n\s]/.test(prefix)) throw new WorkflowCredentialError(400, "Le préfixe est un seul mot, par exemple Bearer (20 caractères au plus).");
    const secret = String(o.secret ?? "");
    if (secret.length < 4 || secret.length > 4000 || /[\r\n]/.test(secret)) throw new WorkflowCredentialError(400, "La clé fait de 4 à 4000 caractères, sur une seule ligne.");
    if ((q.get<{ n: number }>("SELECT COUNT(*) AS n FROM workflow_credentials WHERE owner_id = ?", ownerId)?.n ?? 0) >= MAX_WORKFLOW_CREDENTIALS)
      throw new WorkflowCredentialError(409, "50 clés au plus : supprimes-en une d'abord.");
    const id = newId("wcred");
    q.run("INSERT INTO workflow_credentials (id, owner_id, name, host, header, prefix, secret_enc, created_at, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, ownerId, name, host, location === "query" ? String(o.header) : header, prefix, sealSecret(secret), now(), location);
    return view(q.get<Row>("SELECT * FROM workflow_credentials WHERE id = ?", id)!);
  },
  remove(ownerId: string, id: string) {
    if (!q.run("DELETE FROM workflow_credentials WHERE id = ? AND owner_id = ?", id, ownerId).changes) throw new WorkflowCredentialError(404, "Cette clé n'existe pas.");
  },
  /** Server-only: the header value to send, or null when the key is not the owner's or cannot be opened. */
  secret(ownerId: string, id: string): WorkflowCredentialSecret | null {
    const r = q.get<Row>("SELECT * FROM workflow_credentials WHERE id = ? AND owner_id = ?", id, ownerId);
    if (!r) return null;
    const plain = unsealValue(r.secret_enc);
    if (plain === null) return null;
    q.run("UPDATE workflow_credentials SET last_used_at = ? WHERE id = ?", now(), id);
    // « Basic » with « utilisateur:mot de passe » : the header carries it encoded, as the service expects. A base64 token pasted as it is (no « : » in it) is sent unchanged.
    const basic = r.prefix.toLowerCase() === "basic" && plain.includes(":");
    const token = basic ? Buffer.from(plain, "utf8").toString("base64") : plain;
    return { location: r.location === "query" ? "query" : "header", id: r.id, host: r.host, header: r.header, value: r.prefix ? `${r.prefix} ${token}` : token, ...(basic ? { also: [plain, plain.slice(plain.indexOf(":") + 1)] } : {}) };
  },
};
