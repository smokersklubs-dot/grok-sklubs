import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { body } from "./routeinput.js";
import { tr } from "./i18n.js";
import { publicRoutine, routines } from "./routines.js";
import { identityHistory, identityRevision, restoreIdentity } from "./identityhistory.js";
import { trashNote } from "./agent/memorybook.js";
import { addOwnerMemory } from "./agent/manualmemory.js";
import { decideProposal, IDENTITY_LIMITS, pendingProposals } from "./agent/identity-propose.js";
import { phoneRouteFor } from "./phoneinbound.js";
import { audit, bots, memories, revisions, rows, type BotRecord, type RevisionRecord, type UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * Identity files (SOUL.md / MEMORY.md / HEARTBEAT.md), SKLUBOT-native:
 * three readable documents per bot, rendered from — and written back to — the real stores
 * (bot fields via bots.patch, the memory notes, the routines). Nothing is duplicated:
 * SOUL edits the bot's description/instructions, MEMORY adds/removes real memory notes,
 * HEARTBEAT toggles the real routines. The markdown is a transparent surface over the
 * bot's actual identity, memory and cadence — editable by the owner, owner-only (others: 404).
 *   GET    /bots/:id/identity-files          { soul, memory, heartbeat, memories, routines, counts }
 *   PUT    /bots/:id/identity-files/soul     { content, revision?, base? }  (Description + Instructions sections only)
 *   GET    /bots/:id/identity-files/history  { current, revision, versions }
 *   POST   /bots/:id/identity-files/restore  { id, revision }
 *   POST   /bots/:id/identity-files/memory   { text }     (adds one real memory note)
 *   DELETE /bots/:id/identity-files/memory/:entryId
 *   PUT    /bots/:id/identity-files/heartbeat { content, revision } (checkbox lines toggle routines)
 *   GET    /bots/:id/revisions                every kept version of its settings (newest first)
 *   POST   /bots/:id/revisions/:rid/restore { side?: before|after }  puts that version back (itself kept, undoable)
 * Section headings are a fixed English format (like OpenMuse's files) so parsing is stable
 * whatever the account language; the values stay in the owner's words.
 */
/** The settings a kept version may put back (chantier 7): the ones self_update and SOUL.md change; never autonomy, model or name. */
const RESTORABLE = ["description", "instructions", "shape", "color", "character", "disabledTools"] as const;
// Settings and SOUL.md share the owner's private identity snapshots. Project only
// the changed text fields, without copying private documents into bot_revisions.
function textVersions(bot: BotRecord): RevisionRecord[] {
  const { current, versions, revision } = identityHistory(bot);
  return versions.flatMap((v, i) => {
    const next = i === 0 ? current : versions[i - 1]!;
    const fields = (["description", "instructions"] as const).filter((k) => v[k] !== next[k]);
    if (!fields.length) return [];
    return [{
      id: `identity:${v.id}:${revision}`, botId: bot.id, createdAt: v.at, undoneAt: null,
      before: Object.fromEntries(fields.map((k) => [k, v[k]])),
      after: Object.fromEntries(fields.map((k) => [k, next[k]])),
    }];
  });
}

export function settingVersions(bot: BotRecord, limit = 30): RevisionRecord[] {
  const n = Math.min(100, Math.max(1, Math.trunc(limit) || 30));
  const saved = revisions.list(bot.id, n);
  // A self_update also triggered a snapshot. Keep its original undo handle.
  const projected = textVersions(bot).filter((v) => !saved.some((r) =>
    Math.abs(v.createdAt - r.createdAt) <= 1000 &&
    Object.keys(v.after).every((k) => r.before[k] === v.before[k] && r.after[k] === v.after[k])));
  return [...saved, ...projected].sort((a, b) => b.createdAt - a.createdAt).slice(0, n);
}
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const yesNo = (b: boolean) => (b ? "yes" : "no");

const characterHeading = "## Character (read-only — edit it in Appearance)";

export function identityTooLong(patch: Record<string, unknown>) {
  return (typeof patch.description === "string" && patch.description.length > IDENTITY_LIMITS.description) ||
    (typeof patch.instructions === "string" && patch.instructions.length > IDENTITY_LIMITS.instructions);
}

function renderSoul(bot: BotRecord): string {
  const ch = bot.character;
  return [
    `# SOUL — ${bot.name}`,
    bot.label ? `> ${bot.label}` : "",
    "",
    "## Description",
    bot.description || "",
    "",
    characterHeading,
    `- Type: ${ch.type}${ch.companion ? ` (${ch.companion})` : ""}`,
    `- Eyes: ${ch.eyes} · Mouth: ${yesNo(ch.mouth)} · Cheeks: ${yesNo(ch.cheeks)} · Accessory: ${ch.accessory}`,
    `- Motion: ${ch.idle} · Energy: ${Math.round(ch.intensity * 100)} % · Follows the cursor: ${yesNo(ch.followCursor)} · Blinks: ${yesNo(ch.blink)}`,
    `- Celebrates found gems: ${yesNo(ch.euphoria)}${ch.euphoria ? ` (threshold ${ch.gemThreshold})` : ""} · Shouts: ${yesNo(ch.shout)}`,
    "",
    "## Instructions",
    bot.instructions || "",
    "",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

// Only the generated appearance block separates the two editable sections. In
// particular, every heading after the Instructions opener belongs to its text.
// Keep the original API's short forms ("## Instructions" alone, etc.).
function soulFields(content: string): { description?: string; instructions?: string } | null {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const desc = lines.indexOf("## Description");
  const appearance = lines.findIndex((line, i) => line === characterHeading && lines[i + 1]?.startsWith("- Type: "));
  const start = lines.indexOf("## Instructions", appearance + 1);
  if (appearance >= 0 || lines[0]?.startsWith("# SOUL — ")) {
    if (desc < 0 || appearance <= desc || start !== appearance + 6 ||
        !lines[appearance + 2]?.startsWith("- Eyes: ") || !lines[appearance + 3]?.startsWith("- Motion: ") ||
        !lines[appearance + 4]?.startsWith("- Celebrates found gems: ") || lines[appearance + 5] !== "") return null;
  }
  if (start < 0 && desc < 0) return null;
  const fields: { description?: string; instructions?: string } = {};
  if (desc >= 0 && (start < 0 || desc < start)) {
    const end = appearance >= 0 ? appearance : start >= 0 ? start : lines.length;
    fields.description = lines.slice(desc + 1, end).join("\n").replace(/\n$/, "");
  }
  if (start >= 0) fields.instructions = lines.slice(start + 1).join("\n").replace(/\n$/, "");
  return fields;
}

function renderMemory(bot: BotRecord): string {
  const notes = memories.list(bot.id);
  const body = notes.length
    ? notes.map((m) => `- (${day(m.createdAt)}) <!-- mem:${m.id} -->${m.pinned ? " [pinned]" : ""} ${m.text}`).join("\n")
    : "_(no memories yet)_";
  return `# MEMORY — ${bot.name}\n\n${body}\n`;
}

// Bind edits to the real routine configuration, not transient run timestamps or
// failure counters. A pause, new routine, changed schedule or prompt invalidates
// the old form so it cannot silently restore someone else's stopped routine.
function heartbeatRevision(bot: BotRecord): string {
  const list = routines.forBot(bot.id).sort((a, b) => a.id.localeCompare(b.id)).map((r) => [
    r.id, r.name, r.prompt, r.trigger, r.schedule, r.timezone, r.runAt, r.enabled,
    r.pausedReason, r.skipUnchanged, r.rawInputs,
    r.watch && [r.watch.kind, r.watch.target, r.watch.everyMin],
    r.native && [r.native.accountId, r.native.accountStatus, r.native.query, r.native.channel,
      r.native.mentionsOnly, r.native.leadMin, r.native.everyMin],
  ]);
  return createHash("sha256").update(JSON.stringify([bot.id, bot.generation, list])).digest("hex");
}

function renderHeartbeat(bot: BotRecord, locale: UserRecord["locale"]): string {
  const list = routines.forBot(bot.id).map((r) => publicRoutine(r, locale));
  const body = list.length
    ? list.map((r) => `- [${r.enabled ? "x" : " "}] <!-- routine:${r.id} --> ${r.name} — ${r.describe}${r.nextRunAt ? ` · next: ${day(r.nextRunAt)}` : ""}${r.failures ? ` · failures: ${r.failures}` : ""}`).join("\n")
    : "_(no routines yet — create one from the Routines tab)_";
  return `# HEARTBEAT — ${bot.name}\n\n<!-- Tick or untick a line, then save: it switches that routine on or off. -->\n${body}\n`;
}

export function registerIdentityFileRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  const ownAgent = (c: Context): BotRecord | null => {
    const b = bots.owned(user(c).id, c.req.param("id") ?? "");
    return b && b.kind === "agent" ? b : null;
  };
  const missing = (c: Context) => c.json({ error: refusalText(c, "That bot does not exist.") }, 404);
  const view = (c: Context, b: BotRecord) => ({
    soul: renderSoul(b),
    revision: identityRevision(b),
    memory: renderMemory(b),
    heartbeat: renderHeartbeat(b, user(c).locale),
    heartbeatRevision: heartbeatRevision(b),
    memories: memories.list(b.id).map((m) => ({ id: m.id, text: m.text, date: day(m.createdAt), pinned: !!m.pinned, status: m.status })),
    routines: routines.forBot(b.id).map((r) => {
      const p = publicRoutine(r, user(c).locale);
      return { id: p.id, name: p.name, enabled: p.enabled, describe: p.describe, nextRunAt: p.nextRunAt ?? null, lastRunAt: p.lastRunAt ?? null, failures: p.failures ?? 0 };
    }),
    counts: {
      memories: memories.list(b.id).length,
      routinesEnabled: routines.forBot(b.id).filter((r) => r.enabled).length,
      routinesTotal: routines.forBot(b.id).length,
    },
    proposals: pendingProposals(b).map(({ seq, at, thread, proposal }) => ({ ...proposal, seq, at, thread })),
    phone: { configured: !!process.env.AGENTPHONE_WEBHOOK_SECRET && phoneRouteFor(b.id) !== null, number: phoneRouteFor(b.id) },
  });

  api.get("/bots/:id/identity-files", (c) => {
    const b = ownAgent(c);
    return b ? c.json(view(c, b)) : missing(c);
  });

  api.get("/bots/:id/identity-files/history", (c) => {
    const b = ownAgent(c);
    c.header("Cache-Control", "private, no-store");
    return b ? c.json(identityHistory(b)) : missing(c);
  });

  api.post("/bots/:id/identity-files/restore", async (c) => {
    const { id, revision } = await body(c);
    const b = ownAgent(c);
    if (!b) return missing(c);
    if (!Number.isSafeInteger(id) || id < 1 || typeof revision !== "string" || !revision)
      return c.json({ error: refusalText(c, "Choose an identity version and confirm the current revision.") }, 400);
    const restored = restoreIdentity(user(c).id, b.id, id, revision);
    bots.announce(restored);
    audit(user(c).id, "account", `Identity version ${id} restored for ${b.name}`, b.id);
    c.header("Cache-Control", "private, no-store");
    return c.json(identityHistory(restored));
  });

  const conflict = (c: Context) => c.json({ error: refusalText(c, "The identity changed. Reload before saving.") }, 409);

  api.put("/bots/:id/identity-files/soul", async (c) => {
    const { content, revision, base } = await body(c);
    const b = ownAgent(c);
    if (!b) return missing(c);
    if (revision !== undefined && revision !== identityRevision(b)) return conflict(c);
    if (typeof content !== "string" || content.length > 20_000) return c.json({ error: refusalText(c, "SOUL.md must be text of at most 20,000 characters.") }, 400);
    const patch = soulFields(content);
    if (!patch) return c.json({ error: refusalText(c, "SOUL.md must keep its Description, Character and Instructions headings.") }, 400);
    if (identityTooLong(patch))
      return c.json({ error: refusalText(c, "Keep the description within 500 characters and instructions within 8,000 characters.") }, 400);
    // Older editors send the previously rendered document. Check every section
    // they read and require a baseline for each write, even on a partial edit.
    const fields = ["description", "instructions"] as const;
    if (base !== undefined) {
      const previous = typeof base === "string" && base.length <= 20_000 ? soulFields(base) : null;
      if (!previous || fields.some((key) => (patch[key] !== undefined || previous[key] !== undefined) &&
          previous[key] !== b[key].replace(/\r\n?/g, "\n"))) return conflict(c);
    }
    if (!fields.some((key) => patch[key] !== undefined && patch[key] !== b[key]))
      return c.json({ soul: renderSoul(b), revision: identityRevision(b) });
    bots.patch(b.id, patch);
    const updated = bots.byId(b.id)!;
    const saved = identityRevision(updated);
    rows.append(updated, {
      kind: "event", event: "selfupdate",
      text: tr(user(c).locale, "{bot}'s identity was changed ({what}); the earlier version is kept.", { bot: updated.name, what: "SOUL.md" }),
      undo: { revisionId: `identity:${saved}`, status: "available" },
    }, 0);
    bots.announce(updated);
    audit(user(c).id, "account", `SOUL.md updated for ${b.name}`, b.id);
    return c.json({ soul: renderSoul(updated), revision: saved });
  });

  api.post("/bots/:id/identity-files/memory", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const memory = addOwnerMemory(b, (await body(c)).text, 2_000);
    audit(user(c).id, "account", `Memory added from MEMORY.md for ${b.name}`, b.id);
    return c.json({ entry: memory, ...view(c, bots.byId(b.id)!) });
  });

  api.delete("/bots/:id/identity-files/memory/:entryId", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const entry = memories.owned(user(c).id, c.req.param("entryId") ?? "");
    if (!entry || entry.botId !== b.id) return c.json({ error: refusalText(c, "That memory does not exist.") }, 404);
    trashNote(user(c).id, entry.id);
    audit(user(c).id, "account", `Memory removed from MEMORY.md for ${b.name}`, b.id);
    return c.json({ ok: true, ...view(c, bots.byId(b.id)!) });
  });

  // The bot proposes (identity_propose tool); only the owner answers, and an "allow" applies through
  // the same bots.patch the settings screens use — with a conflict check against the "before" text.
  api.post("/bots/:id/identity-proposals/:seq/answer", async (c) => {
    const { decision, revision } = await body(c);
    const b = ownAgent(c);
    if (!b) return missing(c);
    if (revision !== undefined && revision !== identityRevision(b)) return conflict(c);
    if (decision !== "allow" && decision !== "deny") return c.json({ error: refusalText(c, "decision must be allow or deny.") }, 400);
    const seq = Number(c.req.param("seq"));
    if (!Number.isInteger(seq)) return c.json({ error: refusalText(c, "Unknown proposal.") }, 404);
    const r = decideProposal(b, seq, decision);
    if (!r.ok) return c.json({ error: r.error ?? "That proposal does not exist." }, (r.status ?? 400) as 400 | 404 | 409);
    audit(user(c).id, "account", `Identity proposal ${decision === "allow" ? "approved" : "declined"} for ${b.name}`, b.id);
    return c.json({ ok: true, ...view(c, bots.byId(b.id)!) });
  });

  // Chantier 7: every kept version of the bot's settings, and « Restaurer » — the text it replaces is kept in turn.
  api.get("/bots/:id/revisions", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    c.header("Cache-Control", "private, no-store");
    return c.json({ revisions: settingVersions(b, Number(c.req.query("limit"))).map((r) => ({ ...r, fields: Object.keys(r.after) })) });
  });
  api.post("/bots/:id/revisions/:rid/restore", async (c) => {
    const { side: requested } = await body(c);
    const b = ownAgent(c);
    if (!b) return missing(c);
    const rid = c.req.param("rid") ?? "";
    const text = rid.startsWith("identity:");
    if (text && !rid.endsWith(`:${identityRevision(b)}`)) return conflict(c);
    const rev = text ? textVersions(b).find((v) => v.id === rid) : revisions.byId(rid);
    if (!rev || rev.botId !== b.id) return c.json({ error: refusalText(c, "That version does not exist.") }, 404);
    const side = requested === "after" ? rev.after : rev.before;
    const patch = Object.fromEntries(Object.entries(side).filter(([k]) => (RESTORABLE as readonly string[]).includes(k)));
    if (!Object.keys(patch).length) return c.json({ error: refusalText(c, "Nothing to restore in that version.") }, 400);
    if (identityTooLong(patch)) return c.json({ error: refusalText(c, "That value is too long.") }, 400);
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, (b as unknown as Record<string, unknown>)[k] ?? ""]));
    if (Object.keys(patch).every((k) => before[k] === patch[k])) return c.json({ ok: true, unchanged: true });
    bots.patch(b.id, patch);
    const updated = bots.byId(b.id)!;
    const kept = text ? { id: `identity:${identityRevision(updated)}` } : revisions.create(b.id, before, patch);
    rows.append(updated, { kind: "event", event: "selfupdate", text: tr(user(c).locale, "{bot}'s identity was changed ({what}); the earlier version is kept.", { bot: b.name, what: "restore" }), undo: { revisionId: kept.id, status: "available" } });
    bots.announce(updated);
    audit(user(c).id, "account", `Settings version restored for ${b.name}`, b.id);
    return c.json({ ok: true, revision: kept });
  });

  api.put("/bots/:id/identity-files/heartbeat", async (c) => {
    const { content, revision } = await body(c);
    const b = ownAgent(c);
    if (!b) return missing(c);
    if (typeof content !== "string" || content.length > 20_000) return c.json({ error: refusalText(c, "HEARTBEAT.md is too large (20,000 characters at most).") }, 400);
    if (revision !== heartbeatRevision(b)) return conflict(c);
    const mine = new Map(routines.forBot(b.id).map((r) => [r.id, r]));
    let changed = 0;
    for (const line of content.split("\n")) {
      const m = line.match(/^- \[([ xX])\] <!-- routine:([A-Za-z0-9_-]+) -->/);
      if (!m) continue;
      const cur = mine.get(m[2]!);
      if (!cur) continue;
      const enabled = m[1]!.toLowerCase() === "x";
      if (enabled !== cur.enabled) { routines.update(cur.id, { enabled }); changed++; }
    }
    if (changed) audit(user(c).id, "account", `HEARTBEAT.md: ${changed} routine toggle(s) for ${b.name}`, b.id);
    return c.json({ heartbeat: renderHeartbeat(bots.byId(b.id)!, user(c).locale), heartbeatRevision: heartbeatRevision(b), changed });
  });
}
