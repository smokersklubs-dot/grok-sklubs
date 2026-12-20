import type { Context, Hono } from "hono";
import { body } from "./routeinput.js";
import { publicRoutine, routines } from "./routines.js";
import { decideProposal, pendingProposals } from "./agent/identity-propose.js";
import { phoneRouteFor } from "./phoneinbound.js";
import { audit, bots, memories, revisions, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { tr } from "./i18n.js";

/**
 * Identity files (SOUL.md / MEMORY.md / HEARTBEAT.md), SKLUBOT-native:
 * three readable documents per bot, rendered from — and written back to — the real stores
 * (bot fields via bots.patch, the memory notes, the routines). Nothing is duplicated:
 * SOUL edits the bot's description/instructions, MEMORY adds/removes real memory notes,
 * HEARTBEAT toggles the real routines. The markdown is a transparent surface over the
 * bot's actual identity, memory and cadence — editable by the owner, owner-only (others: 404).
 *   GET    /bots/:id/identity-files          { soul, memory, heartbeat, memories, routines, counts }
 *   PUT    /bots/:id/identity-files/soul     { content }  (Description + Instructions sections only)
 *   POST   /bots/:id/identity-files/memory   { text }     (adds one real memory note)
 *   DELETE /bots/:id/identity-files/memory/:entryId
 *   PUT    /bots/:id/identity-files/heartbeat { content } (checkbox lines toggle routines)
 *   GET    /bots/:id/revisions                every kept version of its settings (newest first)
 *   POST   /bots/:id/revisions/:rid/restore { side?: before|after }  puts that version back (itself kept, undoable)
 * Section headings are a fixed English format (like OpenMuse's files) so parsing is stable
 * whatever the account language; the values stay in the owner's words.
 */
/** The settings a kept version may put back (chantier 7): the ones self_update and SOUL.md change; never autonomy, model or name. */
const RESTORABLE = ["description", "instructions", "shape", "color", "character", "disabledTools"] as const;
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const yesNo = (b: boolean) => (b ? "yes" : "no");

function renderSoul(bot: BotRecord): string {
  const ch = bot.character;
  return [
    `# SOUL — ${bot.name}`,
    bot.label ? `> ${bot.label}` : "",
    "",
    "## Description",
    bot.description || "",
    "",
    "## Character (read-only — edit it in Appearance)",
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

function section(content: string, heading: string): string | null {
  const lines = content.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  // Only SOUL.md's own sections end one: a « ## » sub-heading the owner writes inside the instructions is kept with them.
  const end = rest.findIndex((l) => /^##\s+(Description|Character|Instructions)\b/.test(l.trim()));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

function renderMemory(bot: BotRecord): string {
  const notes = memories.list(bot.id);
  const body = notes.length
    ? notes.map((m) => `- (${day(m.createdAt)}) <!-- mem:${m.id} -->${m.pinned ? " [pinned]" : ""} ${m.text}`).join("\n")
    : "_(no memories yet)_";
  return `# MEMORY — ${bot.name}\n\n${body}\n`;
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
  const missing = (c: Context) => c.json({ error: "That bot does not exist." }, 404);
  const view = (c: Context, b: BotRecord) => ({
    soul: renderSoul(b),
    memory: renderMemory(b),
    heartbeat: renderHeartbeat(b, user(c).locale),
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
    proposals: pendingProposals(b).map(({ seq, at, proposal }) => ({ seq, at, ...proposal })),
    phone: { configured: !!process.env.AGENTPHONE_WEBHOOK_SECRET && phoneRouteFor(b.id) !== null, number: phoneRouteFor(b.id) },
  });

  api.get("/bots/:id/identity-files", (c) => {
    const b = ownAgent(c);
    return b ? c.json(view(c, b)) : missing(c);
  });

  api.put("/bots/:id/identity-files/soul", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const input = await body(c);
    const content = String(input.content ?? "");
    if (content.length > 20_000) return c.json({ error: "SOUL.md is too large (20,000 characters at most)." }, 400);
    const description = section(content, "Description");
    const instructions = section(content, "Instructions");
    if (description === null && instructions === null) return c.json({ error: "SOUL.md must keep its ## Description and ## Instructions sections." }, 400);
    const patch: Record<string, string> = {};
    if (description !== null) patch.description = description === "—" ? "" : description;
    if (instructions !== null) patch.instructions = instructions;
    // Méthode d'agent, en dur: nothing of the owner's text is lost without them knowing.
    const tooLong = identityTooLong(patch);
    if (tooLong) return c.json({ error: tooLong }, 400);
    // Saved over a newer version (the bot or another tab changed it since this page was loaded): refused, not overwritten.
    const base = input.base;
    if (typeof base === "string") {
      const changed = (["Description", "Instructions"] as const).some((h) => { const was = section(base, h); const key = h === "Description" ? "description" : "instructions"; return was !== null && was.replace(/^—$/, "") !== (b[key] ?? "").trim(); });
      if (changed) return c.json({ error: "SOUL.md changed since you opened it (the bot or another window saved it). Reload it, then make your change again." }, 409);
    }
    keepIdentityVersion(b, patch, "SOUL.md");
    bots.patch(b.id, patch);
    bots.announce(b);
    audit(user(c).id, "account", `SOUL.md updated for ${b.name}`, b.id);
    return c.json({ soul: renderSoul(bots.byId(b.id)!) });
  });

  api.post("/bots/:id/identity-files/memory", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const text = String((await body(c)).text ?? "").trim();
    if (!text) return c.json({ error: "Write the fact to remember." }, 400);
    if (text.length > 2_000) return c.json({ error: "A memory note is 2,000 characters at most." }, 400);
    const memory = memories.add(b.id, text, "chat");
    audit(user(c).id, "account", `Memory added from MEMORY.md for ${b.name}`, b.id);
    return c.json({ entry: memory, ...view(c, bots.byId(b.id)!) });
  });

  api.delete("/bots/:id/identity-files/memory/:entryId", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const entry = memories.owned(user(c).id, c.req.param("entryId") ?? "");
    if (!entry || entry.botId !== b.id) return c.json({ error: "That memory does not exist." }, 404);
    memories.removeOwned(user(c).id, entry.id);
    audit(user(c).id, "account", `Memory removed from MEMORY.md for ${b.name}`, b.id);
    return c.json({ ok: true, ...view(c, bots.byId(b.id)!) });
  });

  // The bot proposes (identity_propose tool); only the owner answers, and an "allow" applies through
  // the same bots.patch the settings screens use — with a conflict check against the "before" text.
  api.post("/bots/:id/identity-proposals/:seq/answer", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const decision = String((await body(c)).decision ?? "");
    if (decision !== "allow" && decision !== "deny") return c.json({ error: "decision must be allow or deny." }, 400);
    const seq = Number(c.req.param("seq"));
    if (!Number.isInteger(seq)) return c.json({ error: "Unknown proposal." }, 404);
    const r = decideProposal(b, seq, decision);
    if (!r.ok) return c.json({ error: r.error ?? "That proposal does not exist." }, (r.status ?? 400) as 400 | 404 | 409);
    audit(user(c).id, "account", `Identity proposal ${decision === "allow" ? "approved" : "declined"} for ${b.name}`, b.id);
    return c.json({ ok: true, ...view(c, bots.byId(b.id)!) });
  });

  // Chantier 7: every kept version of the bot's settings, and « Restaurer » — the text it replaces is kept in turn.
  api.get("/bots/:id/revisions", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    return c.json({ revisions: revisions.list(b.id, Number(c.req.query("limit") ?? 30) || 30).map((r) => ({ ...r, fields: Object.keys(r.after) })) });
  });
  api.post("/bots/:id/revisions/:rid/restore", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const rev = revisions.byId(c.req.param("rid") ?? "");
    if (!rev || rev.botId !== b.id) return c.json({ error: "That version does not exist." }, 404);
    const side = (await body(c)).side === "after" ? rev.after : rev.before;
    const patch = Object.fromEntries(Object.entries(side).filter(([k]) => (RESTORABLE as readonly string[]).includes(k)));
    if (!Object.keys(patch).length) return c.json({ error: "Nothing to restore in that version." }, 400);
    const tooLong = identityTooLong(patch);
    if (tooLong) return c.json({ error: tooLong }, 400);
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, (b as unknown as Record<string, unknown>)[k] ?? ""]));
    const kept = revisions.create(b.id, before, patch);
    bots.patch(b.id, patch);
    rows.append(b, { kind: "event", event: "selfupdate", text: tr(users.localeOf(b.userId), "{bot}'s identity was changed ({what}); the earlier version is kept.", { bot: b.name, what: "restore" }), undo: { revisionId: kept.id, status: "available" } });
    bots.announce(bots.byId(b.id));
    audit(user(c).id, "account", `Settings version restored for ${b.name}`, b.id);
    return c.json({ ok: true, revision: kept });
  });

  api.put("/bots/:id/identity-files/heartbeat", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const content = String((await body(c)).content ?? "");
    if (content.length > 20_000) return c.json({ error: "HEARTBEAT.md is too large (20,000 characters at most)." }, 400);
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
    return c.json({ heartbeat: renderHeartbeat(bots.byId(b.id)!, user(c).locale), changed });
  });
}

/** Over the stored limits (description 500, instructions 8,000 characters): the reason, so it is refused, never cut silently. */
export function identityTooLong(patch: Record<string, unknown>): string | null {
  if (typeof patch.description === "string" && patch.description.length > 500) return `The description is too long (${patch.description.length} characters, 500 at most): shorten it, nothing was saved.`;
  if (typeof patch.instructions === "string" && patch.instructions.length > 8000) return `The instructions are too long (${patch.instructions.length} characters, 8,000 at most): shorten them, nothing was saved.`;
  return null;
}

/** Before the owner changes the bot's description or instructions: the earlier text is kept (bot_revisions), with an « Annuler » line in its chat unless `line` is false (the settings form saves often). */
export function keepIdentityVersion(bot: BotRecord, patch: Record<string, unknown>, where: string, line = true): void {
  const keys = (["description", "instructions"] as const).filter((k) => typeof patch[k] === "string" && patch[k] !== (bot[k] ?? ""));
  if (!keys.length) return;
  const before = Object.fromEntries(keys.map((k) => [k, bot[k] ?? ""]));
  const after = Object.fromEntries(keys.map((k) => [k, patch[k]]));
  const rev = revisions.create(bot.id, before, after);
  if (line) rows.append(bot, { kind: "event", event: "selfupdate", text: tr(users.localeOf(bot.userId), "{bot}'s identity was changed ({what}); the earlier version is kept.", { bot: bot.name, what: where }), undo: { revisionId: rev.id, status: "available" } });
}
