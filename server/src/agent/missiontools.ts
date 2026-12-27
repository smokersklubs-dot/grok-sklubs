/**
 * §7 bot tools (docs/experience/MISSIONS-CREATIONS.md): mission_create, mission_update,
 * creation_save_version, creation_link — registered in the disableable "tasks" family (tools.ts).
 * A bot only ever touches missions of its account where it is responsible or a helper, and
 * creations of its own library; everything else is refused in the tool's own words.
 */
import { q } from "../db.js";
import { bots, clip, newId, now, type BotRecord } from "../store.js";
import { creations as trajStore, slugOf } from "./creations.js";
import { resolveTurnMission } from "./missionlinks.js";
import { recordMissionLesson } from "./worklessons.js";
import {
  creationDetail, creationReaders, creationRow, creationSummary, ensureCreationVersions,
  getCreationVersionRow, insertCreationVersion, insertMissionRow, missionDetail, missionReaders,
  missionRow, missionSummary, normalizeCreationSources, normalizeVersionFiles, parseConstraints,
  recordEvent, updateMissionRow, versionOut,
  type CreationRow, type MissionRow,
} from "../missionroutes.js";
import {
  CREATION_KINDS, CREATION_STATUSES, LINK_KINDS, MISSION_STATUSES,
  type CreationVersion, type VersionFile,
} from "../missiontypes.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";
import { missionResultExists } from "./missionproof.js";
import { addPromises, keepPromise, PROOF_KINDS, promisesText, unkeptPromises } from "../missionpromises.js";

const err = (content: string): ToolOutput => ({ content, isError: true, summary: "not done" });
const TERMINAL: ReadonlySet<string> = new Set(["done", "failed", "cancelled"]);
const actorBot = (c: ToolContext) => ({ kind: "bot" as const, id: c.bot.id, name: c.bot.name });

function accountBot(c: ToolContext, id: unknown): BotRecord | null {
  const b = typeof id === "string" ? bots.byId(id) : undefined;
  return b && b.userId === c.user.id ? b : null;
}
function helpersOf(m: MissionRow): string[] {
  try {
    const p = JSON.parse(m.helpers) as unknown;
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
/** A mission of the bot's account where this bot is responsible or a helper (§5, bot tools). */
function botMission(c: ToolContext, id: string): MissionRow | null {
  const m = missionRow(id);
  if (!m || m.user_id !== c.user.id) return null;
  return m.bot_id === c.bot.id || helpersOf(m).includes(c.bot.id) ? m : null;
}
function botCreation(c: ToolContext, id: unknown): CreationRow | null {
  const r = typeof id === "string" && id ? creationRow(id) : null;
  return r && r.bot_id === c.bot.id ? r : null;
}

export const missionTools: BuiltinTool[] = [
  {
    spec: {
      name: "mission_create",
      description: "Create a mission and become responsible for it, linked to this conversation (or to the routine that started this turn). Use it when the work ahead is a durable piece with a goal, constraints or decisions to follow — not for a one-off answer. Returns the mission as JSON.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "The mission's short title" },
          goal: { type: "string", description: "What done looks like, in words" },
          helpers: { type: "array", items: { type: "string" }, description: "Other bots of the account helping" },
          status: { type: "string", enum: [...MISSION_STATUSES] },
          constraints: { type: "object", description: "budgetUsd (number|null), deadline (ms epoch, ISO string or null), approvals (\"default\" or \"ask_first\")" },
          promises: { type: "array", items: { type: "string" }, description: "What will be true when the mission is done, one checkable statement each (at most 10). Each one needs its own proof before the mission can be marked done." },
        },
        required: ["title"],
      },
    },
    activity: "saving", label: "Creating a mission",
    async run(a, c) {
      try {
        const title = clip(String(a.title ?? "").replace(/\s+/g, " ").trim(), 200);
        if (!title) return err("Give the mission a title.");
        const helpers = [...new Set((Array.isArray(a.helpers) ? a.helpers : []).filter((h): h is string => typeof h === "string" && h !== c.bot.id && accountBot(c, h) != null))];
        const status = (MISSION_STATUSES as readonly string[]).includes(String(a.status)) ? String(a.status) : "draft";
        if (status === "done") return err("A new mission has no proof attached yet: create it with another status, attach the result with mission_update, then mark it done.");
        const constraints = parseConstraints(c.user, a.constraints);
        const at = now();
        const m: MissionRow = {
          id: newId("mis"), user_id: c.user.id, created_by: c.user.id, title, goal: clip(String(a.goal ?? ""), 4000),
          status, status_source: "own", progress: null, progress_note: "", bot_id: c.bot.id, helpers: JSON.stringify(helpers),
          budget_usd: constraints.budgetUsd, deadline: constraints.deadline, approvals: constraints.approvals,
          origin_kind: c.origin === "routine" ? "routine" : "conversation", origin_bot_id: c.bot.id,
          origin_generation: c.bot.generation, origin_thread: c.thread ?? 0, origin_seq: null, origin_ref: "",
          rev: 1, created_at: at, updated_at: at, ended_at: TERMINAL.has(status) ? at : null,
        };
        insertMissionRow(m);
        if (a.promises !== undefined) addPromises(m.id, a.promises, { kind: "bot", id: c.bot.id });
        recordEvent("mission", m.id, 1, actorBot(c), "created", title, {}, missionReaders(m));
        const promised = promisesText(m.id, l => missionResultExists(m, c.bot.id, helpersOf(m), l));
        return { content: `Mission created.\n${JSON.stringify(missionSummary(m))}${promised ? `\nPromises to prove:\n${promised}` : ""}`, summary: clip(title, 60) };
      } catch (e) {
        return err((e as Error).message);
      }
    },
  },
  {
    spec: {
      name: "mission_update",
      description: "Update the mission you work on: status, progress and its note, title or goal, responsible bot, helpers, constraints, or one link (decision, execution, page, file, source, routine). For done, attach the result (completed execution, current nonempty library file, page, or rendered creation). Without missionId it targets the mission linked to this conversation. With no change at all it returns the mission's state and constraints.",
      inputSchema: {
        type: "object",
        properties: {
          missionId: { type: "string", description: "Omit to use this conversation's mission" },
          title: { type: "string" },
          goal: { type: "string" },
          status: { type: "string", enum: [...MISSION_STATUSES] },
          progress: { type: "number", description: "0 to 100, or null when unknown" },
          progressNote: { type: "string" },
          botId: { type: "string", description: "New responsible bot (same account)" },
          helpers: { type: "array", items: { type: "string" } },
          constraints: { type: "object", description: "budgetUsd, deadline, approvals — partial" },
          link: { type: "object", description: "{kind, ref, label?} — kind: conversation, message, decision, execution, creation, page, file, source, routine" },
          promises: { type: "array", items: { type: "string" }, description: "Add promises: what will be true at the end, one checkable statement each (at most 10 per mission)." },
          keep: { type: "object", description: "Back one promise with its proof: {promiseId, kind, ref, label?} — kind: execution, decision, page, creation or file (same proofs as done). Refused when the proof cannot be verified." },
          lesson: { type: "string", description: "When the mission ends (done, failed, blocked, uncertain): what you learned, in one or two sentences — what worked, what failed and why. It is kept with the proof and shown to the owner, who validates or rejects it." },
        },
      },
    },
    activity: "saving", label: "Updating the mission",
    async run(a, c) {
      try {
        let row: MissionRow | null = null;
        if (typeof a.missionId === "string" && a.missionId) row = botMission(c, a.missionId);
        else {
          const t = resolveTurnMission(c.bot.id, c.bot.generation, c.thread ?? 0);
          if (t) row = botMission(c, t.id);
        }
        if (!row) return err("No mission matches: give missionId of a mission of your account where you are responsible or a helper, or create one from this conversation first.");
        let linkTarget: { botId: string; generation: number; thread: number; seq: number | null } | null = null;
        let linkKind: string | null = null;
        let linkRef = "";
        let linkLabel = "";
        if (a.link && typeof a.link === "object") {
          const l = a.link as Record<string, unknown>;
          if (!(LINK_KINDS as readonly string[]).includes(String(l.kind)) || typeof l.ref !== "string" || !l.ref.trim()) return err("That link does not work: give a kind and a ref.");
          linkKind = String(l.kind);
          linkRef = clip(l.ref.trim(), 500);
          linkLabel = clip(String(l.label ?? ""), 200);
          if (linkKind === "decision") {
            const ap = q.get<{ bot_id: string; generation: number; seq: number }>("SELECT bot_id, generation, seq FROM approvals WHERE id = ?", linkRef);
            if (!ap || ap.bot_id !== c.bot.id) return err("That decision does not exist.");
            linkTarget = { botId: ap.bot_id, generation: ap.generation, thread: 0, seq: ap.seq };
          } else if (linkKind === "file" || linkKind === "page") {
            linkTarget = { botId: c.bot.id, generation: c.bot.generation, thread: c.thread ?? 0, seq: null };
          } else if (linkKind === "message" || linkKind === "conversation") {
            const parts = linkRef.replace(/^(message|conversation):/, "").split(":");
            if (parts[0] !== c.bot.id) return err("Only your own conversation can be linked.");
            if (parts.length >= 2 && parts[0]) linkTarget = { botId: parts[0], generation: Number(parts[1]) || 0, thread: 0, seq: parts[2] !== undefined ? Number(parts[2]) : null };
          }
        }
        const has = ["title", "goal", "status", "progress", "progressNote", "botId", "helpers", "constraints", "lesson", "promises", "keep"].some((k) => a[k] !== undefined) || linkKind != null;
        const mission = row;
        const verify = (l: { kind: string; ref: string; target_bot_id: string | null }) => missionResultExists(mission, c.bot.id, helpersOf(mission), l);
        if (!has) {
          const promised = promisesText(row.id, verify);
          return {
            content: `Mission ${row.title} (${row.status}) rev ${row.rev}. Constraints: ${JSON.stringify(parseConstraints(c.user, undefined, row))}${promised ? `\nPromises:\n${promised}` : ""} — nothing changed.`,
            summary: clip(row.title, 60),
          };
        }
        if (a.status === "done" && (a.botId !== undefined || a.helpers !== undefined))
          return err("Update the mission team separately before verifying the final result.");
        if ((a.promises !== undefined || a.keep !== undefined) && TERMINAL.has(row.status)) return err("This mission has ended: its promises can no longer change.");
        if (a.promises !== undefined && !addPromises(row.id, a.promises, { kind: "bot", id: c.bot.id }).added && a.status === undefined && a.keep === undefined)
          return err("No promise added: write a new checkable statement (at most 10 per mission).");
        if (a.keep && typeof a.keep === "object") {
          const k = a.keep as Record<string, unknown>;
          const kind = String(k.kind ?? "");
          const ref = typeof k.ref === "string" ? clip(k.ref.trim(), 500) : "";
          const promiseId = Number(k.promiseId);
          if (!(PROOF_KINDS as readonly string[]).includes(kind) || !ref) return err("That proof does not work: give keep {promiseId, kind (execution, decision, page, creation or file), ref}.");
          const proof = { kind, ref, target_bot_id: c.bot.id };
          if (!verify(proof)) return err(`Promise #${promiseId} not kept: that ${kind} cannot be verified (it must exist now, come from this mission's bots and be made after the mission started). Nothing changed.`);
          const label = clip(String(k.label ?? ""), 200);
          if (!keepPromise(row.id, promiseId, proof, label)) return err(`Promise #${promiseId} does not exist on this mission.\n${promisesText(row.id, verify)}`);
          q.run("INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, created_at) VALUES ('mission', ?, ?, ?, ?, ?, ?)", row.id, kind, ref, label, c.bot.id, now());
        }
        if (a.status === "done" && row.status !== "done") {
          const unkept = unkeptPromises(row.id, verify);
          if (unkept.length) return err(`Not marked done: ${unkept.length} promise(s) have no proof that holds now:\n${unkept.map((p) => `- #${p.id} ${p.text}`).join("\n")}\nBack each one with keep {promiseId, kind, ref}, or set status uncertain and say what is missing.`);
        }
        if (a.status === "done" && row.status !== "done" &&
            !missionResultExists(row, c.bot.id, helpersOf(row), linkKind ? { kind: linkKind, ref: linkRef, target_bot_id: linkTarget?.botId ?? c.bot.id } : undefined))
          return err("Not marked done: no proof is attached that can be verified. Supply a completed execution from this mission or a current file, page or creation. An approval alone or an unsupported source is insufficient. Otherwise set status uncertain and say what is missing.");
        const next: MissionRow = { ...row, rev: row.rev + 1, updated_at: now() };
        let change = "updated";
        if (typeof a.title === "string" && clip(a.title.trim(), 200)) next.title = clip(a.title.trim(), 200);
        if (typeof a.goal === "string") next.goal = clip(a.goal, 4000);
        if ((MISSION_STATUSES as readonly string[]).includes(String(a.status))) {
          next.status = String(a.status);
          next.status_source = "own";
          change = "status";
          next.ended_at = TERMINAL.has(next.status) ? next.updated_at : null;
        }
        if ("progress" in a) {
          next.progress = a.progress === null ? null : Math.min(100, Math.max(0, Math.round(Number(a.progress)) || 0));
          if (change === "updated") change = "progress";
        }
        if (typeof a.progressNote === "string") next.progress_note = clip(a.progressNote, 500);
        if (a.botId !== undefined) {
          const b = accountBot(c, a.botId);
          if (!b) return err("That bot is not on your account.");
          next.bot_id = b.id;
        }
        if (Array.isArray(a.helpers)) next.helpers = JSON.stringify([...new Set(a.helpers.filter((h): h is string => typeof h === "string" && h !== next.bot_id && accountBot(c, h) != null))]);
        if (a.constraints !== undefined) {
          const cc = parseConstraints(c.user, a.constraints, row);
          next.budget_usd = cc.budgetUsd;
          next.deadline = cc.deadline;
          next.approvals = cc.approvals;
        }
        updateMissionRow(next);
        if (linkKind) {
          const inserted = q.run(
            "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            next.id, linkKind, linkRef, linkLabel, linkTarget?.botId ?? null, linkTarget?.generation ?? null, linkTarget?.thread ?? null, linkTarget?.seq ?? null, now(),
          ).changes > 0;
          if (inserted && change === "updated") change = "linked";
        }
        recordEvent("mission", next.id, next.rev, actorBot(c), change, next.title, linkKind ? { linkKind, ref: linkRef } : {}, missionReaders(next));
        if (change === "status" || typeof a.lesson === "string") {
          const helpers = helpersOf(next);
          const proofs = q.all<{ kind: string; ref: string; label: string; target_bot_id: string | null }>(
            `SELECT kind, ref, label, target_bot_id FROM work_links WHERE object_kind = 'mission' AND object_id = ?
              AND kind IN ('execution','decision','page','creation','file') ORDER BY created_at, id`, next.id)
            .filter((l) => missionResultExists(next, c.bot.id, helpers, l))
            .map((l) => `${l.kind}: ${l.label || l.ref}`);
          recordMissionLesson({ id: next.id, userId: next.user_id, botId: c.bot.id, title: next.title, goal: next.goal, status: next.status, note: next.progress_note ?? "", lesson: typeof a.lesson === "string" ? a.lesson : "", proofs });
        }
        const promised = promisesText(next.id, l => missionResultExists(next, c.bot.id, helpersOf(next), l));
        return { content: `${JSON.stringify(missionSummary(next))}${promised ? `\nPromises:\n${promised}` : ""}`, summary: clip(next.title, 60) };
      } catch (e) {
        return err((e as Error).message);
      }
    },
  },
  {
    spec: {
      name: "creation_save_version",
      description: "Record a new immutable version of a creation in your library (created here when creationId is omitted). baseVersionId must be the current version id (omit it to build on the current one); a stale base is refused with the latest version's id. files are paths in your library, as [{path}] or plain path strings.",
      inputSchema: {
        type: "object",
        properties: {
          creationId: { type: "string", description: "Omit to create the creation (title then required)" },
          title: { type: "string" },
          kind: { type: "string", enum: [...CREATION_KINDS] },
          missionId: { type: "string" },
          baseVersionId: { type: "string", description: "The version this one builds on (default: current)" },
          summary: { type: "string" },
          files: { type: "array", items: { type: ["string", "object"] }, description: "Library paths, as strings or {path} objects" },
          sources: { type: "array", items: { type: "object" }, description: "{kind: url|file|creation|message, ref, title}" },
        },
        required: ["files"],
      },
    },
    activity: "saving", label: "Saving a creation version",
    async run(a, c) {
      try {
        let row: CreationRow;
        const existing = typeof a.creationId === "string" && a.creationId ? botCreation(c, a.creationId) : null;
        if (typeof a.creationId === "string" && a.creationId && !existing) return err("That creation is not in your library.");
        if (existing) {
          row = ensureCreationVersions(existing);
        } else {
          const title = clip(String(a.title ?? "").replace(/\s+/g, " ").trim(), 200);
          if (!title) return err("Give the creation a title (or an existing creationId).");
          if (a.missionId && !botMission(c, String(a.missionId))) return err("That mission is not one you can work on.");
          let slug = slugOf(title) || "creation";
          for (let i = 2; trajStore.bySlug(c.bot.id, slug); i++) slug = `${slugOf(title) || "creation"}-${i}`;
          const at = now();
          const id = newId("cre");
          q.run(
            "INSERT INTO creations (id, bot_id, slug, title, stage, generation, seq, kind, status, mission_id, current_version_id, rev, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            id, c.bot.id, slug, title, "study", null, null,
            (CREATION_KINDS as readonly string[]).includes(String(a.kind)) ? String(a.kind) : "other",
            "draft", a.missionId ? String(a.missionId) : null, null, 1, c.user.id, at, at,
          );
          const made = creationRow(id);
          if (!made) return err("That creation could not be created.");
          row = made;
        }
        const base = a.baseVersionId === undefined ? row.current_version_id : (a.baseVersionId as string | null);
        const r = insertCreationVersion({
          creationId: row.id, baseVersionId: base, summary: clip(String(a.summary ?? ""), 500),
          files: normalizeVersionFiles(a.files), sources: normalizeCreationSources(a.sources), author: actorBot(c),
        });
        if ("missing" in r) return err("That creation is not in your library.");
        if ("conflict" in r) {
          const latest = r.creation.current_version_id ? getCreationVersionRow(r.creation.current_version_id) : null;
          return err(`That creation changed since your base version. Latest version: ${latest?.id ?? "none"} (n=${latest?.n ?? 0})${latest?.summary ? ` — ${latest.summary}` : ""}. Save again with baseVersionId set to that id.`);
        }
        recordEvent("creation", r.version.creation_id, r.creation.rev, actorBot(c), "version", r.version.summary, { versionId: r.version.id }, creationReaders(r.creation));
        return { content: JSON.stringify({ creation: creationSummary(r.creation, c.user.id), version: versionOut(r.creation, r.version, c.user.id) }), summary: clip(`${r.creation.title} · v${r.version.n}`, 60) };
      } catch (e) {
        return err((e as Error).message);
      }
    },
  },
  {
    spec: {
      name: "creation_link",
      description: "Link one of your library creations to a mission of your account, add a source to its current version (this records a new version with the source added), or change its status.",
      inputSchema: {
        type: "object",
        properties: {
          creationId: { type: "string" },
          missionId: { type: "string", description: "A mission of your account (null to unlink)" },
          status: { type: "string", enum: [...CREATION_STATUSES] },
          source: { type: "object", description: "{kind: url|file|creation|message, ref, title}" },
        },
        required: ["creationId"],
      },
    },
    activity: "saving", label: "Linking a creation",
    async run(a, c) {
      try {
        const found = botCreation(c, a.creationId);
        if (!found) return err("That creation is not in your library.");
        let row = ensureCreationVersions(found);
        const patchFields: string[] = [];
        const patchVals: (string | number | null)[] = [];
        if (a.missionId !== undefined) {
          if (a.missionId !== null && !botMission(c, String(a.missionId))) return err("That mission is not one you can work on.");
          patchFields.push("mission_id = ?");
          patchVals.push(a.missionId === null ? null : String(a.missionId));
        }
        if ((CREATION_STATUSES as readonly string[]).includes(String(a.status))) {
          patchFields.push("status = ?");
          patchVals.push(String(a.status));
        }
        if (patchFields.length) {
          q.run(`UPDATE creations SET ${patchFields.join(", ")}, rev = rev + 1, updated_at = ? WHERE id = ?`, ...patchVals, now(), row.id);
          const reread = creationRow(row.id);
          if (reread) row = reread;
        }
        let change = "updated";
        const src = a.source as { kind?: unknown; ref?: unknown; title?: unknown } | undefined;
        if (src && typeof src === "object") {
          const normalized = normalizeCreationSources([src]);
          if (!normalized.length) return err("That source does not work: give kind (url, file, creation or message), ref and title.");
          const current = row.current_version_id ? getCreationVersionRow(row.current_version_id) : null;
          if (!current) return err("Save a first version of this creation before adding a source.");
          const files = (JSON.parse(current.files) as VersionFile[]).map(({ available: _drop, ...f }) => f);
          const sources = [...normalizeCreationSources(JSON.parse(current.sources) as CreationVersion["sources"]), normalized[0]];
          const r = insertCreationVersion({ creationId: row.id, baseVersionId: current.id, summary: current.summary, files, sources, author: actorBot(c) });
          if (!("ok" in r)) return err("That creation changed since you opened it; try again.");
          row = r.creation;
          change = "version";
          recordEvent("creation", row.id, row.rev, actorBot(c), "version", r.version.summary, { versionId: r.version.id }, creationReaders(row));
        } else if (patchFields.length) {
          recordEvent("creation", row.id, row.rev, actorBot(c), "updated", row.title, {}, creationReaders(row));
        }
        return { content: JSON.stringify(creationSummary(row, c.user.id)), summary: clip(row.title, 60) };
      } catch (e) {
        return err((e as Error).message);
      }
    },
  },
];
