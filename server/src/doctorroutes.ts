import { lstatSync, statfsSync } from "node:fs";
import path from "node:path";
import { buildInfo } from "./buildinfo.js";
import type { Hono } from "hono";
import { config, ROOT } from "./config.js";
import { q } from "./db.js";
import { keyring } from "./datakey.js";
import { healthList } from "./health.js";
import { hostedMode, isOperator } from "./hosted.js";
import { pauses } from "./pauses.js";
import { twoFactorOn } from "./twofactor.js";
import { backupView } from "./autobackup.js";
import { backupStatus } from "./monitor.js";
import { botsWall, lookAtBotsWall } from "./botswall.js";
import { bots, type UserRecord } from "./store.js";
import { awaitsAgreement, modelAvailable, resolveModel } from "./llm/index.js";
import { botModelRef, cachedHealth } from "./modelhealth.js";
import { doctorFindings, doctorSummary, type DoctorFacts, type PathPerms } from "./doctor.js";
import { PERMISSION_PRESET_NAMES } from "./agent/permission-presets.js";
import { QWEN_MODEL_CONTEXT } from "./qwen-models.js";
import { TOOL_GROUPS } from "./shared.js";
import { registerStepGuideRoutes } from "./stepguide.js";
import { registerDoctorFixRoutes } from "./doctorfix.js";

/**
 * L153 « Docteur », registered after the session check (routes.ts):
 *   GET /doctor   { findings, summary, install: boolean, node } — read-only. The installation lines (secret, https,
 *   permissions, disk, backups) are only for the instance owner or an operator; everyone gets their own account's lines.
 *   One of them asks the awake computers whether the host's firewall is in place (botswall.ts), read-only as well.
 * Nothing is written, fixed or sent anywhere — except by « Corriger » on a safe line (doctorfix.ts, its own routes).
 */
function perms(p: string): PathPerms {
  try { const s = lstatSync(p); return { exists: true, isSymlink: s.isSymbolicLink(), mode: s.mode & 0o777 }; } catch { return { exists: false, isSymlink: false, mode: 0 }; }
}
function freeBytes(dir: string): number | null {
  try { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

export function doctorFacts(user: UserRecord, now = Date.now()): DoctorFacts {
  const owner = isOperator(user.id);
  const health = healthList(user.id);
  const backup = owner ? backupView() : null;
  // A bot "without a model": its model is the demo one, or names a provider that is no longer set up here (the turn
  // then falls back to the demo model). "Down": the last health check of its model, if still fresh, was not fine.
  const agents = bots.list(user.id).filter((b) => b.kind === "agent");
  let botsNoModel = 0, botsModelDown = 0;
  for (const b of agents) {
    let ref = botModelRef(b);
    let usable = false;
    try { usable = !ref.startsWith("demo:") && modelAvailable(ref, user.id); } catch { usable = false; }
    // Prod audit P8: the server default may be "demo:demo" while the account really answers with another model (the free
    // relay): what counts is the model the turn resolves to, as the chat header shows it (workcontext.ts).
    if (!usable && !b.model) try { const r = resolveModel(ref, user.id); if (r.provider.id !== "demo" && !awaitsAgreement(`${r.provider.id}:${r.model}`, user.id)) { usable = true; ref = `${r.provider.id}:${r.model}`; } } catch { /* none */ }
    if (!usable) { botsNoModel++; continue; }
    const h = cachedHealth(user.id, ref, now);
    if (h && h.status !== "ok" && h.status !== "skipped") botsModelDown++;
  }
  return {
    now,
    install: owner && backup ? {
      nodeVersion: process.version,
      sessionSecretLength: config.sessionSecret.length,
      publicUrl: config.publicUrl,
      trustProxy: config.trustProxy,
      openSignup: config.openSignup,
      hosted: hostedMode(),
      allowedEmails: config.allowedEmails.length,
      setupCode: !!config.setupCode,
      users: q.get<{ n: number }>("SELECT COUNT(*) AS n FROM users")?.n ?? 0,
      dataKey: keyring().current.source,
      hostShell: config.hostShell,
      botsWall: botsWall(),
      freeBytes: freeBytes(config.dataDir),
      dataDir: perms(config.dataDir),
      database: perms(config.dbPath),
      envFile: perms(path.join(ROOT, ".env")),
      // The server's own backup script (deploy/backup.sh) counts too: with it working and the in-app backup off, Docteur
      // said « sauvegarde désactivée » while Surveillance said « OK » (audit 16/12).
      backup: scriptBackupOk(backup.configured && backup.enabled)
        ?? { configured: backup.configured, enabled: backup.enabled, lastOkAt: backup.lastOk?.startedAt ?? null, failures: backup.failures },
    } : null,
    account: {
      twoFactor: twoFactorOn(user.id),
      models: null,
      vaultProblems: health.filter((h) => h.state === "broken" || h.state === "reconnect").length,
      bots: agents.length,
      pausedAll: !!pauses.state(user.id).all,
      botsNoModel,
      botsModelDown,
    },
    composition: { permissionPresets: [...PERMISSION_PRESET_NAMES], qwenWindows: { ...QWEN_MODEL_CONTEXT }, toolGroups: [...TOOL_GROUPS] },
  };
}

export function registerDoctorRoutes(api: Hono<any>) {
  registerStepGuideRoutes(api); // L153 / L145 « pas à pas » and « ce qui reste à installer » (stepguide.ts)
  registerDoctorFixRoutes(api); // « Corriger »: the safe, reversible fixes only (doctorfix.ts)
  api.get("/doctor", async (c) => {
    const user = c.get("user") as UserRecord;
    if (isOperator(user.id)) await lookAtBotsWall(); // a few seconds at most, from computers already awake (botswall.ts)
    const facts = doctorFacts(user);
    const findings = doctorFindings(facts);
    return c.json({ findings, summary: doctorSummary(findings), install: !!facts.install, node: facts.install ? process.version : null, build: buildInfo(), composition: facts.composition ?? null }); // build: the same as /api/health
  });
}

/** The backup script's last run, as Docteur's backup facts, when the in-app backup is off and the script did work. */
function scriptBackupOk(inAppOn: boolean): { configured: boolean; enabled: boolean; lastOkAt: number; failures: number } | null {
  if (inAppOn) return null;
  const st = backupStatus();
  return st && st.ok && st.source === "script" ? { configured: true, enabled: true, lastOkAt: st.at, failures: 0 } : null;
}
