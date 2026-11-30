import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import { config } from "./config.js";
import { ownerId } from "./googlelogin.js";
import { hostedMode } from "./hosted.js";
import { tr } from "./i18n.js";
import { audit, type UserRecord } from "./store.js";

/**
 * Platform item 8 — « Mise à jour du serveur » in the interface, for the server's owner on a self-hosted Sklubot.
 *
 * The app never updates itself (it runs in a read-only container and has no access to the host's git or docker).
 * The host's deploy/auto-update.sh does, when its owner installed it (systemd timers) and turned it on
 * (SKLUBOT_AUTO_UPDATE=1): signed version tags only, a backup first, a health check and automatic rollback.
 *  - Status: after each attempt the script copies its state into the app's data folder (DATA_DIR/update-status.json:
 *    the attempt's result and message, the commit running on the host, the main branch's commit at the last fetch,
 *    whether automatic updates are on). Nothing is fetched from the Internet by the app; no endpoint is involved.
 *  - Button: « Mettre à jour maintenant » writes DATA_DIR/update-request.json; the script's « request » timer (every
 *    2 minutes) sees it, removes it and makes one attempt now, outside its quiet window, with all the same checks.
 *  - Without the script set up: the page shows how to update by hand (bash deploy/update.sh) or set it up.
 * Hosted mode: the operator updates; the button is refused. Owner of the server only (403 for any other account).
 */
const statusFile = () => path.join(config.dataDir, "update-status.json");
const requestFile = () => path.join(config.dataDir, "update-request.json");
const RESULTS = new Set(["off", "waiting", "refused", "uptodate", "available", "updated", "rolled_back", "restored", "error", "requested"]);
const COMMIT = /^[0-9a-f]{7,40}$/, TAG = /^[\w.+-]{1,60}$/;
export const HOW_TO = "sudo bash deploy/auto-update.sh install   (then SKLUBOT_AUTO_UPDATE=1 in .env and a signer in deploy/allowed_signers) — or by hand: bash deploy/update.sh";

interface HostStatus { at?: string; result?: string; message?: string; version?: string; current?: string; currentTag?: string; main?: string; auto?: string }
function readStatus(): HostStatus | null {
  try {
    const st = statSync(statusFile());
    if (!st.isFile() || st.size > 8192) return null;
    const v = JSON.parse(readFileSync(statusFile(), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}
const str = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : null);

export function updateView() {
  const s = readStatus();
  const deployed = str(s?.current, COMMIT) ?? str(process.env.SKLUBOT_COMMIT, COMMIT);
  const main = str(s?.main, COMMIT);
  const requested = existsSync(requestFile());
  const configured = !!s;
  const auto = s?.auto === "1";
  return {
    hosted: hostedMode(), configured, auto, deployed, deployedTag: str(s?.currentTag, TAG), main,
    behind: !!deployed && !!main && !main.startsWith(deployed.slice(0, 7)) && !deployed.startsWith(main.slice(0, 7)),
    last: s ? { at: typeof s.at === "string" ? s.at.slice(0, 30) : null, result: RESULTS.has(String(s.result)) ? String(s.result) : "unknown", message: typeof s.message === "string" ? s.message.replace(/[\u0000-\u001f]/g, " ").slice(0, 300) : "", version: str(s.version, TAG) } : null,
    requested, canRequest: configured && auto && !hostedMode() && !requested, howTo: HOW_TO,
  };
}

export function registerServerUpdateRoutes(api: Hono<any>) {
  const owner = (c: Context) => {
    const user = c.get("user") as UserRecord;
    return ownerId() === user.id ? user : null;
  };
  api.get("/server/update", (c) => {
    const user = owner(c);
    if (!user) return c.json({ error: tr((c.get("user") as UserRecord).locale, "Only the owner of this server can see this.") }, 403);
    return c.json(updateView());
  });
  api.post("/server/update", async (c) => {
    const user = owner(c);
    if (!user) return c.json({ error: tr((c.get("user") as UserRecord).locale, "Only the owner of this server can see this.") }, 403);
    const b = await c.req.json().catch(() => ({})) as { confirm?: unknown; cancel?: unknown };
    if (b.cancel === true) { try { unlinkSync(requestFile()); } catch { /* none */ } return c.json(updateView()); }
    const v = updateView();
    if (v.hosted) return c.json({ error: tr(user.locale, "In hosted mode the operator updates the server.") }, 403);
    if (!v.configured || !v.auto) return c.json({ error: tr(user.locale, "Automatic updates are not set up on this server yet: see the instructions.") }, 409);
    if (v.requested) return c.json({ error: tr(user.locale, "An update was already asked for: it starts within 2 minutes.") }, 409);
    if (b.confirm !== true) return c.json({ error: tr(user.locale, "Confirm first.") }, 400);
    writeFileSync(requestFile(), JSON.stringify({ kind: "update", at: new Date().toISOString(), by: user.id }), { mode: 0o600 });
    audit(user.id, "account", "Server update asked for from the interface (deploy/auto-update.sh applies it: signed version, backup, health check, rollback)");
    return c.json(updateView());
  });
}
