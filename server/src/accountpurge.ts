import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { db, q } from "./db.js";

/**
 * « Supprimer mon compte » (CPT-10), the part the foreign keys do not do. Most of an account's rows go with
 * `DELETE FROM users` (ON DELETE CASCADE from users or bots). The tables below were added later without such a key:
 * without this module their rows stayed behind after the deletion (sealed vault-provider settings, remote agents'
 * tokens, shared links still open to the public, live documents, usage…). Everything here is keyed by the deleted
 * account's own ids, collected before the deletion; nothing belonging to another account is touched.
 * One exception: user_blocks rows NAMING the deleted person in someone else's « Bloquer » list (moderation.ts) go too,
 * since they hold that person's name and id.
 * test/account-delete.test.ts checks that every table of the schema is either cascaded, listed here, or knowingly kept.
 */

/** Tables holding the account's rows under a user column but without a cascading foreign key. */
export const ACCOUNT_KEYED: readonly (readonly [table: string, column: string])[] = [
  ["usage", "user_id"], ["user_blocks", "blocked_id"], ["upload_sessions", "owner"], ["social_attempts", "owner_id"], ["chat_mutes", "user_id"],
  ["live_activity_tokens", "user_id"], ["vault_live", "user_id"], ["free_requests", "user_id"],
  ["member_threads", "user_id"], ["mail_signatures", "user_id"], ["bot_post_log", "user_id"], ["bot_post_channels", "user_id"],
  ["private_bots", "user_id"], ["team_followups", "user_id"], ["team_task_assignees", "user_id"], ["team_alert_sends", "user_id"],
  ["model_switches", "user_id"], ["routine_pacing", "user_id"], ["computer_hours", "user_id"], ["computer_hours_cap", "user_id"],
  ["bot_themes", "user_id"], ["bot_theme_applied", "user_id"], ["helper_inherit", "user_id"], ["image_readings", "user_id"],
  ["browser_timezones", "user_id"], ["team_ask_policy", "user_id"], ["section_leads", "user_id"], ["page_links", "user_id"],
  ["image_daily", "user_id"], ["relay_file_access", "user_id"], ["live_docs", "user_id"], ["phone_requests", "user_id"],
  ["plugins", "user_id"], ["remote_agents", "user_id"], ["vault_contacts", "user_id"], ["craft_version_notices", "user_id"],
  ["meeting_bot_live", "user_id"], ["meeting_bot_sessions", "user_id"], ["meeting_bot_settings", "user_id"],
  ["meeting_bot_scheduled", "user_id"], ["owner_availability", "user_id"], ["held_messages", "user_id"],
  ["bot_link_shares", "user_id"], ["workflow_drafts", "owner_id"], ["personal_commands", "user_id"], ["send_keys", "user_id"],
  ["routine_calendar_feeds", "user_id"], ["passkey_challenges", "user_id"], ["crm_event_cursor", "user_id"],
];

/** Tables holding rows of the account's bots (and helpers) under a bot column without a cascading foreign key. */
export const BOT_KEYED: readonly (readonly [table: string, column: string])[] = [
  ["usage", "bot_id"], ["upload_sessions", "bot"], ["chat_mutes", "bot_id"], ["live_activity_tokens", "bot_id"],
  ["room_usage", "bot_id"], ["bot_model_modes", "bot_id"], ["member_chat_mode", "bot_id"], ["member_threads", "bot_id"],
  ["bot_post_log", "bot_id"], ["private_bots", "bot_id"], ["model_switches", "bot_id"], ["undo_actions", "bot_id"],
  ["end_checks", "bot_id"], ["routine_checklists", "bot_id"], ["turn_unprotected", "bot_id"], ["plan_mode", "bot_id"],
  ["bot_themes", "bot_id"], ["engine_sessions", "bot_id"], ["skill_pass", "bot_id"], ["section_leads", "bot_id"],
  ["steer_notes", "bot_id"], ["wake_later", "bot_id"], ["auto_continue", "bot_id"], ["branch_contexts", "bot_id"],
  ["phone_requests", "bot_id"], ["plugins", "bot_id"], ["meeting_bot_sessions", "bot_id"], ["meeting_bot_settings", "bot_id"],
  ["meeting_bot_scheduled", "bot_id"], ["parked_approvals", "bot_id"], ["held_messages", "bot_id"], ["stop_recaps", "bot_id"],
  ["late_answers", "bot_id"], ["telegram_voice_text", "bot_id"], ["channel_failed_sends", "bot_id"], ["send_keys", "bot_id"],
  ["bot_link_shares", "source_bot_id"], ["peer_review_panel", "bot"], ["work_links", "target_bot_id"],
  ["helper_queue", "parent_id"], ["helper_formats", "helper_id"],
];

/** Tables keyed by one of the account's routines, skills, goals, helper queues or API keys. */
const CHILD_KEYED: readonly (readonly [table: string, column: string, of: keyof AccountIds])[] = [
  ["routine_options", "routine_id", "routines"], ["routine_delivery", "routine_id", "routines"],
  ["routine_pacing", "routine_id", "routines"], ["routine_run_track", "routine_id", "routines"],
  ["routine_checklists", "routine_id", "routines"], ["skill_plus", "skill_id", "skills"],
  ["goal_criteria", "goal_id", "goals"], ["goal_reviews", "goal_id", "goals"],
  ["helper_queue_formats", "queue_id", "helperQueues"], ["botapi_retry", "key_id", "apiKeys"],
];

/** What an account owns, read before anything is deleted (afterwards the cascades have taken the parents away). */
export interface AccountIds {
  userId: string; bots: string[]; routines: string[]; skills: string[]; goals: string[]; helperQueues: string[];
  apiKeys: string[]; runs: string[]; missions: string[]; creations: string[]; workspaces: string[]; sections: string[];
}

const exists = (table: string) => !!q.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", table);
const hasColumn = (table: string, column: string) => q.all<{ name: string }>(`PRAGMA table_info("${table}")`).some((c) => c.name === column);
/** Ids from a table that may not exist yet (several are created when their module first loads). */
function ids(table: string, column: string, where: string, values: string[]): string[] {
  if (!values.length || !exists(table) || !hasColumn(table, column)) return [];
  const out: string[] = [];
  for (let i = 0; i < values.length; i += 400) {
    const part = values.slice(i, i + 400);
    out.push(...q.all<{ v: unknown }>(`SELECT "${column}" AS v FROM "${table}" WHERE ${where} IN (${part.map(() => "?").join(",")})`, ...part).filter((r) => r.v != null).map((r) => String(r.v)));
  }
  return out;
}
function del(table: string, column: string, values: string[]): number {
  if (!values.length || !exists(table) || !hasColumn(table, column)) return 0;
  let n = 0;
  for (let i = 0; i < values.length; i += 400) {
    const part = values.slice(i, i + 400);
    n += Number(q.run(`DELETE FROM "${table}" WHERE "${column}" IN (${part.map(() => "?").join(",")})`, ...part).changes);
  }
  return n;
}

export function collectAccountIds(userId: string): AccountIds {
  const bots = ids("bots", "id", "user_id", [userId]);
  const routines = ids("routines", "id", "bot_id", bots);
  return {
    userId, bots, routines,
    skills: ids("skills", "id", "bot_id", bots),
    goals: ids("bot_goals", "id", "bot_id", bots),
    helperQueues: ids("helper_queue", "id", "parent_id", bots),
    apiKeys: ids("bot_api_keys", "id", "bot_id", bots),
    runs: ids("routine_run_track", "run_id", "routine_id", routines),
    missions: ids("missions", "id", "user_id", [userId]),
    creations: ids("creations", "id", "bot_id", bots),
    workspaces: ids("workspaces", "id", "owner_id", [userId]),
    sections: ids("bot_sections", "id", "user_id", [userId]),
  };
}

/**
 * Creation versions and mission/creation activity are append-only (triggers *_no_delete, 048-missions-creations.ts),
 * so the cascade from bots used to abort the whole account deletion. Their owner's deletion is the one legitimate
 * exception: in one transaction the delete guard is lifted, the account's own trail removed, and the identical guard
 * put back. Other accounts' trails are never selected.
 */
export function purgeImmutableTrails(a: Pick<AccountIds, "missions" | "creations">): void {
  if (!a.missions.length && !a.creations.length) return;
  const guards = ["creation_versions_no_delete", "work_events_no_delete"]
    .map((name) => q.get<{ name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name = ?", name))
    .filter((g): g is { name: string; sql: string } => !!g?.sql);
  q.tx(() => {
    for (const g of guards) db.exec(`DROP TRIGGER "${g.name}"`);
    try {
      del("creation_versions", "creation_id", a.creations);
      for (const [kind, list] of [["mission", a.missions], ["creation", a.creations]] as const) {
        for (let i = 0; i < list.length; i += 400) {
          const part = list.slice(i, i + 400); const marks = part.map(() => "?").join(",");
          if (exists("work_events")) q.run(`DELETE FROM work_events WHERE object_kind = ? AND object_id IN (${marks})`, kind, ...part);
          if (exists("work_links")) q.run(`DELETE FROM work_links WHERE object_kind = ? AND object_id IN (${marks})`, kind, ...part);
        }
      }
    } finally {
      for (const g of guards) db.exec(g.sql);
    }
  });
}

/**
 * The administration log keeps its lines when an account goes (dates, plans, amounts, payment numbers), without the
 * person's address: the log's edit guard is lifted, the address replaced by the account's id in the lines this account
 * wrote and taken out of the others' details, and the identical guard put back, in one transaction. Same for the plan
 * invitations sent to that address: a used one loses it, an unused one is removed (without an address it would open to
 * whoever has the link). The addresses the account had before (the one it was invited at, those in its own lines) go the
 * same way, unless another account has taken one since: then only this account's own invitation and lines lose it.
 */
export function forgetAccountAddress(userId: string, email: string): void {
  if (!email || !exists("admin_audit")) return;
  const before = q.all<{ email: string }>("SELECT email FROM plan_invites WHERE used_by = ? UNION SELECT actor_label FROM admin_audit WHERE actor_id = ? AND instr(actor_label, '@') > 0", userId, userId);
  const addresses = [...new Set([email, ...before.map((r) => r.email)].map((a) => a.trim().toLowerCase()))].filter((a) => a && !q.get("SELECT 1 AS x FROM users WHERE lower(email) = ?", a));
  const guard = q.get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'admin_audit_no_update'");
  const whole = (address: string) => new RegExp(`(?<![\\w.+-])${address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-]|\\.\\w)`, "gi");
  q.tx(() => {
    if (guard?.sql) db.exec("DROP TRIGGER admin_audit_no_update");
    try {
      q.run("UPDATE admin_audit SET actor_label = actor_id WHERE actor_id = ? AND actor_label <> actor_id", userId);
      for (const a of addresses) for (const r of q.all<{ id: number; detail: string }>("SELECT id, detail FROM admin_audit WHERE instr(lower(detail), ?) > 0", a))
        q.run("UPDATE admin_audit SET detail = ? WHERE id = ?", r.detail.replace(whole(a), "(address erased)"), r.id);
    } finally {
      if (guard?.sql) db.exec(guard.sql);
    }
    for (const a of addresses) {
      q.run("DELETE FROM plan_invites WHERE email = ? AND used_at IS NULL", a);
      q.run("UPDATE plan_invites SET email = '' WHERE email = ?", a);
    }
    q.run("UPDATE plan_invites SET email = '' WHERE used_by = ?", userId);
  });
}

/** Deleting a single bot (retire.ts) needs the same exception for the trails of its creations. */
export function purgeBotTrails(botId: string): void {
  purgeImmutableTrails({ missions: [], creations: ids("creations", "id", "bot_id", [botId]) });
}

/** Rows left without a cascading key (see the lists above), in one transaction. Returns how many rows went. */
export function purgeAccountLeftovers(a: AccountIds): number {
  return q.tx(() => {
    let n = 0;
    for (const [t, c] of ACCOUNT_KEYED) n += del(t, c, [a.userId]);
    for (const [t, c] of BOT_KEYED) n += del(t, c, a.bots);
    for (const [t, c, of] of CHILD_KEYED) n += del(t, c, a[of] as string[]);
    n += del("routine_run_ends", "run_id", a.runs);
    // Team memory of the account's own spaces (its workspaces and sections) and the guest links into them.
    if (exists("team_notes")) for (const [kind, list] of [["workspace", a.workspaces], ["section", a.sections]] as const)
      for (const id of list) n += Number(q.run("DELETE FROM team_notes WHERE scope_kind = ? AND scope_id = ?", kind, id).changes);
    n += del("team_guests", "workspace_id", a.workspaces);
    return n;
  });
}

const safe = (id: string) => id.replace(/[^\w-]/g, "_");
/** Files kept outside the bots' workspaces: creation copies, file versions, board attachments, vault CLI homes. */
export function removeAccountFiles(a: Pick<AccountIds, "userId" | "bots">): void {
  const rm = (p: string) => { try { rmSync(p, { recursive: true, force: true }); } catch { /* the rest still goes */ } };
  for (const b of a.bots) { rm(path.join(config.dataDir, "creations", safe(b))); rm(path.join(config.dataDir, "file-versions", safe(b))); }
  if (/^[\w-]+$/.test(a.userId)) rm(path.join(config.dataDir, "board", a.userId));
  let providers: string[] = [];
  try { providers = readdirSync(path.join(config.dataDir, "vault-cli")); } catch { /* none */ }
  for (const p of providers) rm(path.join(config.dataDir, "vault-cli", p, a.userId.replace(/[^a-zA-Z0-9_-]/g, "_")));
}

/**
 * « Exporter mes données » (CPT-10): the account's work kept outside the bots' conversations, which the export left out.
 * Only the account's own rows (its user id, or its own bots); columns holding tokens, hashes or sealed data are not
 * selected (page addresses, share links, sealed contact data and remote agents' tokens stay out of the file).
 */
export function exportWork(userId: string, botIds: string[]): Record<string, unknown[]> {
  const rows = (table: string, cols: string, column: string, values: string[], order = "") => {
    if (!values.length || !exists(table) || !hasColumn(table, column)) return [];
    const out: unknown[] = [];
    for (let i = 0; i < values.length; i += 400) {
      const part = values.slice(i, i + 400);
      out.push(...q.all(`SELECT ${cols} FROM "${table}" WHERE "${column}" IN (${part.map(() => "?").join(",")}) ${order}`, ...part));
    }
    return out;
  };
  const me = [userId];
  const missions = rows("missions", "*", "user_id", me, "ORDER BY created_at");
  const creations = rows("creations", "*", "bot_id", botIds, "ORDER BY created_at");
  const missionIds = missions.map((m: any) => String(m.id)); const creationIds = creations.map((c: any) => String(c.id));
  const events = (kind: string, list: string[]) => rows("work_events", "*", "object_id", list, "ORDER BY id").filter((e: any) => e.object_kind === kind);
  return {
    missions, missionEvents: events("mission", missionIds),
    creations, creationVersions: rows("creation_versions", "*", "creation_id", creationIds, "ORDER BY created_at"), creationEvents: events("creation", creationIds),
    boardTasks: rows("board_tasks", "*", "user_id", me, "ORDER BY created_at"), boardIdeas: rows("board_ideas", "*", "user_id", me, "ORDER BY number"),
    boardFiles: rows("board_files", "id, owner_kind, owner_id, name, type, size, added_at", "user_id", me),
    goals: rows("bot_goals", "*", "user_id", me), chantiers: rows("chantiers", "*", "user_id", me), flows: rows("flows", "*", "user_id", me),
    workflowDrafts: rows("workflow_drafts", "*", "owner_id", me), liveDocs: rows("live_docs", "id, title, text, revision, bots, created_at, updated_at", "user_id", me),
    brandKits: [...rows("user_brand", "*", "user_id", me), ...rows("project_brand", "*", "user_id", me)],
    facts: [...rows("validated_facts", "*", "user_id", me), ...rows("project_facts", "*", "user_id", me)],
    composioConnectionHistory: rows("composio_auth_attempts", "id, toolkit, status, created_at, expires_at, verified_at", "user_id", me),
    privateDesignSystems: rows("design_private_systems", "*", "user_id", me),
    designJournal: [...rows("design_journal", "*", "user_id", me), ...rows("project_design_journal", "*", "user_id", me)],
    documents: rows("doc_base", "*", "user_id", me), siteNotes: rows("site_notes", "*", "user_id", me),
    pages: rows("pages", "bot_id, title, path, visibility, created_at", "user_id", me), themes: rows("bot_themes", "*", "user_id", me),
    contacts: rows("vault_contacts", "id, label, bots, created_at, updated_at", "user_id", me),
    otherAgents: rows("remote_agents", "id, kind, name, url, created_at", "user_id", me),
    plugins: rows("plugins", "id, bot_id, name, version, status", "user_id", me),
  };
}
