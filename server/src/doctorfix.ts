import { chmodSync, lstatSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { config, ROOT } from "./config.js";
import { isOperator } from "./hosted.js";
import { audit, type UserRecord } from "./store.js";
import { tr } from "./i18n.js";

/**
 * L153 « Docteur » — the « Corriger » button (sweep reports OpenClaw `doctor --fix`, behaviour only; our own code). It
 * does ONLY fixes that are safe and can be undone, and exactly these (SAFE_FIXES): the permissions of this installation's
 * own files —
 *   - the data folder readable or writable by others  → owner only (chmod 700);
 *   - the database file (sklubot.db) or .env readable or writable by others → owner only (chmod 600).
 * Never through a symbolic link (lstat; a link is left to the owner), never on Windows (these modes do not apply there),
 * only for the instance owner or an operator (the same people who see those lines). Each fix keeps the mode it found and
 * « Annuler » puts it back — only if nobody changed the mode since. Everything else (the session secret, HTTPS, the
 * setup code, open sign-up, the host shell, the disk, backups, two-factor sign-in, the vault, paused bots) is a decision
 * or needs a restart: it stays a « Pas à pas » card (stepguide.ts), never fixed by a click.
 */
export const SAFE_FIXES: Record<string, { target: "data" | "database" | "env"; mode: number }> = {
  "fs.data_dir.perms_world_writable": { target: "data", mode: 0o700 },
  "fs.data_dir.perms_group_writable": { target: "data", mode: 0o700 },
  "fs.data_dir.perms_readable": { target: "data", mode: 0o700 },
  "fs.database.perms_writable": { target: "database", mode: 0o600 },
  "fs.database.perms_world_readable": { target: "database", mode: 0o600 },
  "fs.database.perms_group_readable": { target: "database", mode: 0o600 },
  "fs.env.perms_writable": { target: "env", mode: 0o600 },
  "fs.env.perms_world_readable": { target: "env", mode: 0o600 },
  "fs.env.perms_group_readable": { target: "env", mode: 0o600 },
};
export const isSafeFix = (checkId: string) => Object.hasOwn(SAFE_FIXES, checkId);

export class FixError extends Error { constructor(public status: 400 | 403 | 404 | 409, message: string) { super(message); } }
const targetPath = (t: "data" | "database" | "env") => (t === "data" ? config.dataDir : t === "database" ? config.dbPath : path.join(ROOT, ".env"));

/** Applies one safe fix. Returns the mode found before (for « Annuler ») and the mode now. */
export function applyFix(user: Pick<UserRecord, "id">, checkId: string, o: { platform?: string; pathOf?: typeof targetPath } = {}): { before: number; after: number } {
  const fix = SAFE_FIXES[checkId];
  if (!fix) throw new FixError(400, "This line is not fixed by a click: follow its step-by-step card.");
  if (!isOperator(user.id)) throw new FixError(403, "Only the owner of this installation can fix its files.");
  if ((o.platform ?? process.platform) === "win32") throw new FixError(409, "On Windows these permissions are set in the folder's properties: follow the step-by-step card.");
  const p = (o.pathOf ?? targetPath)(fix.target);
  let st;
  try { st = lstatSync(p); } catch { throw new FixError(404, "That file is not there any more."); }
  if (st.isSymbolicLink()) throw new FixError(409, "That path is a link: change the file it points to yourself (step-by-step card).");
  const before = st.mode & 0o777;
  chmodSync(p, fix.mode);
  audit(user.id, "system", `Doctor: ${checkId} fixed (mode ${before.toString(8)} → ${fix.mode.toString(8)})`);
  return { before, after: fix.mode };
}

/** « Annuler »: the mode found before, back — only when the file still has the mode the fix set. */
export function undoFix(user: Pick<UserRecord, "id">, checkId: string, before: unknown, o: { pathOf?: typeof targetPath } = {}): void {
  const fix = SAFE_FIXES[checkId];
  const mode = Number(before);
  if (!fix || !Number.isInteger(mode) || mode < 0 || mode > 0o777) throw new FixError(400, "Nothing to undo.");
  if (!isOperator(user.id)) throw new FixError(403, "Only the owner of this installation can fix its files.");
  const p = (o.pathOf ?? targetPath)(fix.target);
  let st;
  try { st = lstatSync(p); } catch { throw new FixError(404, "That file is not there any more."); }
  if (st.isSymbolicLink() || (st.mode & 0o777) !== fix.mode) throw new FixError(409, "The file was changed since: nothing was undone.");
  chmodSync(p, mode);
  audit(user.id, "system", `Doctor: ${checkId} undone (mode ${mode.toString(8)} back)`);
}

export function registerDoctorFixRoutes(api: Hono<any>) {
  const guard = (user: UserRecord, run: () => unknown) => { try { return run(); } catch (e) { if (e instanceof FixError) return { error: tr(user.locale, e.message), status: e.status }; throw e; } };
  api.get("/doctor/fixes", (c) => c.json({ safe: Object.keys(SAFE_FIXES) }));
  api.post("/doctor/fix", async (c) => {
    const user = c.get("user") as UserRecord;
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const r = guard(user, () => applyFix(user, String(b.checkId ?? ""))) as { error?: string; status?: 400 | 403 | 404 | 409; before?: number; after?: number };
    return r.error ? c.json({ error: r.error }, r.status!) : c.json({ ok: true, checkId: b.checkId, before: r.before, after: r.after });
  });
  api.post("/doctor/fix/undo", async (c) => {
    const user = c.get("user") as UserRecord;
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const r = guard(user, () => { undoFix(user, String(b.checkId ?? ""), b.before); return {}; }) as { error?: string; status?: 400 | 403 | 404 | 409 };
    return r.error ? c.json({ error: r.error }, r.status!) : c.json({ ok: true });
  });
}
