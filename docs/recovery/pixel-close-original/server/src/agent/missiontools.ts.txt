/**
 * Missions and Créations — the bots' side (docs/experience/MISSIONS-CREATIONS.md §7): four tools of the « tasks » family
 * (switched off per bot like the others) and the automatic links of a turn that works for a mission.
 *
 * A bot only touches its own account's missions it is responsible for or helps on, and the créations of its own library.
 * Its replies are for the model (English, like every tool); what the owner reads comes from the activity (missioni18n.ts).
 */
import { q } from "../db.js";
import { mt } from "../missioni18n.js";
import type { ConversationTarget, MissionDetail } from "../missiontypes.js";
import { addMissionLink, createMission, currentMission, decisionResolved, missionRow, updateMission, type MissionRow } from "../missions.js";
import { bots, clip, type BotRecord } from "../store.js";
import { links, recordActivity, recordChange, WorkError, type Actor } from "../workcore.js";
import { createCreation, creationRow, saveVersion, updateCreation } from "../workcreations.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";

/** What these tools read of the running turn (loop.ts Turn): its conversation, the goal it runs, the routine that started it. */
interface TurnView { generation?: number; thread?: number; goalId?: string; ruleScope?: { routineId?: string | null } }
const turnOf = (c: ToolContext): TurnView => (c.turn && typeof c.turn === "object" ? c.turn as TurnView : {});
const placeOf = (c: ToolContext): ConversationTarget => {
  const t = turnOf(c);
  const generation = t.generation ?? c.bot.generation;
  const thread = c.thread ?? t.thread ?? 0;
  // The message the turn answers: the latest of the user's in this conversation place.
  const seq = q.get<{ seq: number }>("SELECT seq FROM rows WHERE bot_id = ? AND generation = ? AND COALESCE(thread, 0) = ? AND kind = 'message' AND json_extract(body, '$.role') = 'user' ORDER BY seq DESC LIMIT 1", c.bot.id, generation, thread)?.seq ?? null;
  return { botId: c.bot.id, generation, thread, seq };
};
const asBot = (c: ToolContext): Actor => ({ kind: "bot", id: c.bot.id });
const fail = (text: string): ToolOutput => ({ content: text, isError: true, summary: "not saved" });
const english = (e: WorkError) => mt("en", e.message, e.vars);
const helpersOf = (m: MissionRow): string[] => { try { const v = JSON.parse(m.helpers); return Array.isArray(v) ? v : []; } catch { return []; } };

/** The mission a bot names, or the one its conversation works for; only one it is responsible for or helps on. */
function missionFor(c: ToolContext, id: unknown): MissionRow | string {
  const t = turnOf(c);
  const m = id ? missionRow(String(id)) : currentMission(c.bot.id, t.generation ?? c.bot.generation, c.thread ?? t.thread ?? 0, t.goalId);
  if (!m) return id ? "That mission does not exist." : "No mission is linked to this conversation: give mission_id, or create one with mission_create.";
  if (m.user_id !== c.bot.userId || (m.bot_id !== c.bot.id && !helpersOf(m).includes(c.bot.id))) return "That mission is not one you are responsible for or help on.";
  return m;
}

/** One paragraph the model reads after each mission tool: where it stands and what to respect. */
function brief(m: MissionDetail): string {
  const c = m.constraints;
  const parts = [`Mission ${m.id} “${m.title}”: ${m.state}${m.progress != null ? `, ${m.progress} %` : ""}${m.progressNote ? ` (${m.progressNote})` : ""}.`];
  if (c.budgetUsd != null) parts.push(`Mission ceiling: $${c.budgetUsd.toFixed(2)} — stay under it and ask the owner before going past it.`);
  if (c.deadline != null) parts.push(`Deadline: ${new Date(c.deadline).toISOString()}.`);
  if (c.approvals === "ask_first") parts.push("Approvals: ask the owner before any outside action of this mission, even one you could do alone.");
  if (m.pendingDecisions) parts.push(`${m.pendingDecisions} decision(s) wait for the owner.`);
  return parts.join(" ");
}

/** The owner's bots named by id or name (helpers). Unknown names are reported, never invented. */
function botsNamed(bot: BotRecord, raw: unknown): { ids: string[]; unknown: string[] } {
  const ids: string[] = [], unknown: string[] = [];
  const all = bots.list(bot.userId, true).filter((b) => b.kind === "agent");
  for (const n of Array.isArray(raw) ? raw.map(String).slice(0, 10) : []) {
    const b = all.find((x) => x.id === n) ?? all.find((x) => x.name.toLowerCase() === n.trim().toLowerCase());
    if (b) ids.push(b.id); else unknown.push(n);
  }
  return { ids, unknown };
}

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });

export const missionTools: BuiltinTool[] = [
  {
    spec: {
      name: "mission_create",
      description: "Create a mission for substantial work the owner asked for (several steps, a result to deliver, decisions to come): it carries the goal, who does it, its constraints, its decisions and its results, and the owner follows it in Missions. You are responsible; it is linked to this conversation, so what you publish or save while working on it is linked too. Do not create one for a quick answer.",
      inputSchema: { type: "object", properties: {
        title: str("A short title (a few words)"), goal: str("The goal and how to know it is done, in the owner's words"),
        helpers: { type: "array", items: { type: "string" }, description: "Optional: your teammates (names) who help" },
        budget_usd: num("Optional: the mission's ceiling in US dollars, if the owner gave one"),
        deadline: str("Optional: when it must be done, as a date and time with its time zone (e.g. 2026-12-20T18:00+01:00)"),
        approvals: { type: "string", enum: ["default", "ask_first"], description: "ask_first if the owner wants to approve every outside action of this mission" },
        status: { type: "string", enum: ["draft", "waiting", "running"], description: "running (default) if you start now" },
      }, required: ["title"] },
    },
    activity: "saving", label: "Creating a mission", group: "tasks", audited: true,
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      const helpers = botsNamed(c.bot, a.helpers);
      if (helpers.unknown.length) return fail(`No teammate called ${helpers.unknown.map((x) => `“${x}”`).join(", ")}. Nothing was created.`);
      const t = turnOf(c);
      const target = placeOf(c);
      const routineId = t.ruleScope?.routineId ?? null;
      try {
        const m = createMission(c.bot.userId, {
          title: a.title, goal: a.goal, botId: c.bot.id, helpers: helpers.ids, status: a.status ?? "running",
          constraints: { ...(a.budget_usd != null ? { budgetUsd: Number(a.budget_usd) } : {}), ...(a.deadline ? { deadline: String(a.deadline) } : {}), ...(a.approvals ? { approvals: a.approvals } : {}) },
        }, asBot(c), { origin: routineId ? { kind: "routine", target, ref: routineId } : { kind: "conversation", target } });
        return { content: `${brief(m)} Update it with mission_update as you go (progress, state, links); save results with creation_save_version.`, summary: clip(m.title, 60) };
      } catch (e) { if (e instanceof WorkError) return fail(`${english(e)} Nothing was created.`); throw e; }
    },
  },
  {
    spec: {
      name: "mission_update",
      description: "Update a mission you work on: progress (0–100) with a short note, its state (running, waiting, decision, paused, blocked, stopped, done, failed, uncertain, cancelled), or a link (a page, a file of your library, a web source, a decision, an execution). Without mission_id: the mission of this conversation. With nothing to change it tells you where the mission stands and its constraints. Say « uncertain » when you cannot know whether an outside action went through — never « done ».",
      inputSchema: { type: "object", properties: {
        mission_id: str("Optional: the mission's id"), progress: num("Optional: 0 to 100"), note: str("Optional: one line on where it stands"),
        status: { type: "string", enum: ["running", "waiting", "decision", "paused", "blocked", "stopped", "done", "failed", "uncertain", "cancelled"], description: "Optional: the new state" },
        link: { type: "object", description: "Optional: something to link", properties: {
          kind: { type: "string", enum: ["page", "file", "source", "decision", "execution", "message", "creation"] },
          ref: str("page: its token; file: its path in your library; source: its address; decision: the approval id; execution: board:<id>, goal:<id>, bgtask:<id>; creation: its id"),
          label: str("Optional: a few words"),
        }, required: ["kind", "ref"] },
      } },
    },
    activity: "saving", label: "Updating a mission", group: "tasks",
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      const m = missionFor(c, a.mission_id);
      if (typeof m === "string") return fail(m);
      try {
        let out = updateMission(c.bot.userId, m.id, { ...(a.status !== undefined ? { status: a.status } : {}), ...(a.progress !== undefined ? { progress: a.progress } : {}), ...(a.note !== undefined ? { progressNote: a.note } : {}) }, asBot(c));
        if (a.link && typeof a.link === "object") out = addMissionLink(c.bot.userId, m.id, a.link, asBot(c));
        return { content: brief(out), summary: clip(`${out.title} · ${out.state}`, 60) };
      } catch (e) { if (e instanceof WorkError) return fail(`${english(e)} Nothing was changed.`); throw e; }
    },
  },
  {
    spec: {
      name: "creation_save_version",
      description: "Save a version of a result (a document, code, an app or artifact, an image, a video, a set of files, a report) so the owner finds it in Créations with its versions, its mission and its sources. The files must be in your library (a published page: its HTML file); they are referenced, not copied. First version: give a title (and kind). Next versions: give creation_id and base_version_id, the version you started from — if someone saved a newer one meanwhile, nothing is saved and you get the latest to start again from.",
      inputSchema: { type: "object", properties: {
        creation_id: str("The creation's id (absent: a new creation, or the one of yours with this title)"),
        title: str("The creation's title (for a new one)"),
        kind: { type: "string", enum: ["document", "code", "app", "artifact", "page", "image", "video", "audio", "files", "report", "other"], description: "What it is (for a new one)" },
        base_version_id: str("The version you started from (absent only for the first version)"),
        summary: str("One line: what this version changes"),
        files: { type: "array", items: { type: "string" }, description: "Paths in your library (20 at most)" },
        sources: { type: "array", items: { type: "object", properties: { url: { type: "string" }, title: { type: "string" } }, required: ["url"] }, description: "Optional: the web sources this version used" },
        status: { type: "string", enum: ["draft", "review"], description: "Optional: review when you hand it to the owner for review" },
        mission_id: str("Optional: its mission (default: the mission of this conversation)"),
      }, required: ["files", "summary"] },
    },
    activity: "saving", label: "Saving a version", group: "tasks", audited: true,
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      const place = placeOf(c);
      const mission = a.mission_id ? missionFor(c, a.mission_id) : currentMission(c.bot.id, place.generation, place.thread, turnOf(c).goalId);
      if (typeof mission === "string") return fail(mission);
      try {
        let id = a.creation_id ? String(a.creation_id) : "";
        if (id) { const r = creationRow(id); if (!r || r.bot_id !== c.bot.id) return fail("That creation is not one of yours."); }
        else {
          const title = String(a.title ?? "").trim();
          if (!title) return fail("Give the creation's title (first version) or its creation_id.");
          const same = q.get<{ id: string }>("SELECT id FROM creations WHERE bot_id = ? AND lower(title) = lower(?) ORDER BY updated_at DESC LIMIT 1", c.bot.id, title);
          id = same?.id ?? createCreation(c.bot.userId, { botId: c.bot.id, title, kind: a.kind ?? "other", missionId: mission?.id }, asBot(c), { origin: place }).id;
        }
        const sources = Array.isArray(a.sources) ? a.sources.map((s: any) => ({ kind: "url", ref: String(s?.url ?? s ?? ""), title: String(s?.title ?? "") })) : undefined;
        const { version, creation } = saveVersion(c.bot.userId, id, { baseVersionId: a.base_version_id ?? null, summary: a.summary, files: a.files, sources, ...(mission && !creationRow(id)!.mission_id ? { missionId: mission.id } : {}) }, asBot(c), { origin: place });
        if (a.status && a.status !== creation.status) updateCreation(c.bot.userId, id, { status: a.status }, asBot(c));
        return { content: `Version ${version.n} of “${creation.title}” saved (creation ${creation.id}, version ${version.id}${creation.missionId ? `, mission ${creation.missionId}` : ""}). Next time, base_version_id = ${version.id}.`, summary: clip(`${creation.title} · v${version.n}`, 60) };
      } catch (e) {
        if (!(e instanceof WorkError)) throw e;
        const latest = e.extra.latest as { id: string; n: number; author: { name: string }; summary: string } | null | undefined;
        if (e.extra.code === "version_conflict") return fail(latest ? `Not saved: version ${latest.n} (${latest.id}, by ${latest.author.name}: “${latest.summary}”) is newer than the one you started from. Read it, bring your change onto it, then save again with base_version_id = ${latest.id}.` : "Not saved: this creation has no version yet — save again without base_version_id.");
        return fail(`${english(e)} Nothing was saved.`);
      }
    },
  },
  {
    spec: {
      name: "creation_link",
      description: "Link one of your creations to a mission, add a web source it used, or set its status (draft, review).",
      inputSchema: { type: "object", properties: {
        creation_id: str("The creation's id"), mission_id: str("Optional: the mission it belongs to"),
        source: { type: "object", properties: { url: { type: "string" }, title: { type: "string" } }, required: ["url"], description: "Optional: a web source" },
        status: { type: "string", enum: ["draft", "review"], description: "Optional" },
      }, required: ["creation_id"] },
    },
    activity: "saving", label: "Linking a creation", group: "tasks",
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      const r = creationRow(String(a.creation_id ?? ""));
      if (!r || r.bot_id !== c.bot.id) return fail("That creation is not one of yours.");
      try {
        if (a.mission_id) { const m = missionFor(c, a.mission_id); if (typeof m === "string") return fail(m); updateCreation(c.bot.userId, r.id, { missionId: m.id }, asBot(c)); }
        if (a.source?.url) {
          const url = String(a.source.url).trim();
          if (!/^https?:\/\/\S+$/i.test(url)) return fail("A source is a web address (http or https). Nothing was changed.");
          if (links.add(r.owner_id, "creation", r.id, "source", url, String(a.source.title ?? ""))) recordChange("creation", r.id, asBot(c), "linked", "linked", "Linked: {kind} {label}", { kind: "source", label: String(a.source.title ?? "") || url, ref: url });
        }
        if (a.status) updateCreation(c.bot.userId, r.id, { status: a.status }, asBot(c));
        return { content: `Creation ${r.id} “${r.title}” updated.`, summary: clip(r.title, 60) };
      } catch (e) { if (e instanceof WorkError) return fail(`${english(e)} Nothing was changed.`); throw e; }
    },
  },
];

const OWN = new Set(missionTools.map((t) => t.spec.name).concat(["creation_render"]));
const pageSlug = (name: unknown) => String(name ?? "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60) || "page";

/** The page a page or artifact tool just made or changed (its token and title), when it can be told. */
function pageTouched(botId: string, tool: string, input: Record<string, any>): { token: string; title: string } | null {
  if (["page_publish", "page_edit", "artifact_update", "artifact_react_update"].includes(tool)) {
    const s = pageSlug(input.name);
    return q.get<{ token: string; title: string }>("SELECT token, title FROM pages WHERE bot_id = ? AND path IN (?, ?) LIMIT 1", botId, `pages/${s}.html`, `artifacts/${s}.html`) ?? null;
  }
  if (["artifact_create", "artifact_from_file", "artifact_react_create"].includes(tool)) return q.get<{ token: string; title: string }>("SELECT token, title FROM pages WHERE bot_id = ? ORDER BY created_at DESC LIMIT 1", botId) ?? null;
  return null;
}

/**
 * After every tool of a turn that works for a mission (loop.ts afterTool): a line of activity, and what it produced linked
 * to the mission (a page or an artifact, a saved file). Never breaks the turn.
 */
export function noteMissionOutput(turn: { bot: BotRecord; generation: number; thread?: number; goalId?: string }, call: { name: string; input: Record<string, any> }, out: { isError?: boolean; summary?: string }) {
  if (OWN.has(call.name)) return;
  try {
    const m = currentMission(turn.bot.id, turn.generation, turn.thread ?? 0, turn.goalId);
    if (!m) return;
    const actor: Actor = { kind: "bot", id: turn.bot.id };
    recordActivity("mission", m.id, actor, "tool", out.isError ? "{tool} failed." : "{tool}: {summary}", { tool: call.name, summary: clip(out.summary ?? "", 120) || "—" });
    if (out.isError) return;
    const page = pageTouched(turn.bot.id, call.name, call.input ?? {});
    if (page && links.add(m.user_id, "mission", m.id, "page", page.token, page.title)) recordChange("mission", m.id, actor, "linked", "output", "Linked: {kind} {label}", { kind: "page", label: page.title, ref: page.token });
    const file = call.name === "file_save" ? String(call.input?.filename ?? "").trim() : "";
    if (file && links.add(m.user_id, "mission", m.id, "file", clip(file, 600), file.split("/").pop() ?? file)) recordChange("mission", m.id, actor, "linked", "output", "Linked: {kind} {label}", { kind: "file", label: file, ref: file });
  } catch (err) { console.error("[missions]", (err as Error).message); }
}

/** An approval was answered (loop.ts decideApproval): its missions get a line and a live event. */
export function noteDecisionAnswered(approvalId: string) {
  try { decisionResolved(approvalId); } catch (err) { console.error("[missions]", (err as Error).message); }
}
