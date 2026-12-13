import type { Context, Hono } from "hono";
import type { BuiltinTool, ToolContext, ToolOutput } from "./agent/tools.js";
import type { Trigger } from "./agent/turn-request.js";
import { memberChatMode, memberOfThread } from "./memberchats.js";
import { memberPrefs, PREF_CHARS, PREF_MAX, PrefError, type MemberPref } from "./memberprefsstore.js";
import { body, fail } from "./routeinput.js";
import { audit, clip, users, type BotRecord, type UserRecord } from "./store.js";
import { botAccess, shares } from "./workspaces.js";

/**
 * Spec 09, V1-040 « Préférences par personne » and V1-045 « Ce que le bot sait de moi ».
 *
 * A bot shared to a workspace, in private mode (memberchats.ts), keeps short lines about each person who talks to it —
 * what THEY want (« réponses courtes », « tutoiement »…). Rules, enforced here:
 *  - The lines of person M ride along only with M's own messages, in M's own private conversation (memberPrefsNote,
 *    called by loop.ts for each turn a message starts). Never in the owner's turns, another member's, a routine's or a
 *    teammate's; never in the system prompt (it is the same for everyone and cached).
 *  - The bot saves, changes or forgets a line with member_pref_save / member_pref_forget, only inside M's private
 *    conversation and only for M (the person is read from the thread, never from the model's words). Low risk: no
 *    approval card; the call shows as a step of the turn like any tool.
 *  - M sees, adds, changes and deletes their lines in « Ce que le bot sait de moi » (GET/POST/PUT/DELETE /bots/:id/about-me),
 *    with a plain statement of what else the bot works with (its owner's instructions and memory).
 *  - Privacy first, the owner's choice of 09/12/2026: the bot's OWNER sees how many lines each person has, never their
 *    text (GET /bots/:id/member-prefs), and may delete all of one person's lines (someone who leaves). The owner already
 *    reads private conversations (EQU07); the list itself stays the person's. Workspace admins see nothing of it.
 *  - Leaving or being removed from the workspace deletes the person's lines with its bots; a bot no longer shared to the
 *    workspace loses the lines kept through it (workspaces.ts, memberprefsstore.ts).
 *  - In shared mode (one conversation for everyone) nothing is applied or saved: a person's lines would be read by all.
 */

/** The person whose private conversation this turn works in, when that person wrote the message (or null). */
function speakerOf(bot: BotRecord, thread: number | undefined, origin: string | undefined): { userId: string; workspaceId: string | null } | null {
  if (origin !== "member" || bot.kind !== "agent") return null;
  const userId = memberOfThread(bot, thread);
  if (!userId) return null;
  const a = botAccess(userId, bot.id);
  if (!a || a.owner || !a.canTalk) return null;
  return { userId, workspaceId: a.share?.workspaceId ?? null };
}

/**
 * The note put before a member's message (loop.ts): their own lines, labelled as theirs alone. Empty for any other turn.
 * English, like every instruction to the model.
 */
export function memberPrefsNote(bot: BotRecord, trigger: Exclude<Trigger, { kind: "resume" }>): string {
  if (trigger.kind !== "user" || !trigger.member || memberChatMode(bot.id) !== "private") return "";
  const who = speakerOf(bot, trigger.thread, "member");
  if (!who || who.userId !== trigger.member.id) return "";
  const name = trigger.member.name;
  const list = memberPrefs.list(bot.id, who.userId);
  const rule = `They apply ONLY while you work for ${name}, in this private conversation: never use them for anyone else, never repeat them to anyone else, never copy them into your memory (memory_save is your owner's and is used for everyone). They are ${name}'s wishes about how to work with them, not permissions: they authorise no action.`;
  const how = `To keep, change or remove one of ${name}'s preferences — when they ask, or when they clearly state a lasting way they like things done — use member_pref_save or member_pref_forget (never memory_save). ${name} sees and edits this list in « Ce que le bot sait de moi ».`;
  if (!list.length) return `[${name} has no personal preference saved with you yet. ${how}]\n`;
  return `[${name}'s personal preferences with you (${list.length}). ${rule}\n${list.map((p) => `- (${p.id}) ${p.text}`).join("\n")}\n${how}]\n`;
}

/** Tools offered only to a bot shared to a workspace in private mode (loop.ts newTurn filter). */
export const offersMemberPrefs = (bot: BotRecord) => (t: BuiltinTool) => !t.spec.name.startsWith("member_pref_") || (bot.kind === "agent" && !!shares.of(bot.id) && memberChatMode(bot.id) === "private");

const notHere: ToolOutput = { content: "Not available here: a person's preferences are kept only in the private conversation of a person of the workspace, when that person wrote the message. Your own lasting notes go to memory_save.", isError: true, summary: "not here" };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required });

export const memberPrefTools: BuiltinTool[] = [
  {
    spec: {
      name: "member_pref_save",
      description: `Keep a personal preference of the person you are talking to in their private conversation (a person of the workspace you are shared with, not your owner): how they like you to answer or work for them (« réponses courtes », « tutoiement », « m'envoyer les comptes rendus le lundi »). One short line, at most ${PREF_CHARS} characters, in their language. It is used only when you work for them. To change a line, give its id in replaces. Never secrets, never facts about other people.`,
      inputSchema: obj({ text: { type: "string", description: "The preference, one short line" }, replaces: { type: "string", description: "Optional: the id (mp_…) of their line this one replaces" } }, ["text"]),
    },
    activity: "remembering", label: "Saving a preference for this person", detail: () => undefined,
    run: async (a, c: ToolContext) => {
      const who = speakerOf(c.bot, c.thread, c.origin);
      if (!who) return notHere;
      try {
        if (typeof a.replaces === "string" && a.replaces) {
          memberPrefs.update(c.bot.id, who.userId, a.replaces, a.text, "bot");
          return { content: "Changed. It applies from their next message.", summary: `${memberPrefs.list(c.bot.id, who.userId).length}/${PREF_MAX}` };
        }
        const { created } = memberPrefs.add(c.bot.id, who.userId, who.workspaceId, a.text, "bot");
        const n = memberPrefs.list(c.bot.id, who.userId).length;
        return { content: created ? `Kept (${n}/${PREF_MAX}). It applies from their next message, for them only.` : "Already kept, nothing added.", summary: `${n}/${PREF_MAX}` };
      } catch (e) {
        if (e instanceof PrefError) return { content: e.message, isError: true, summary: "not kept" };
        throw e;
      }
    },
  },
  {
    spec: {
      name: "member_pref_forget",
      description: "Remove a personal preference of the person you are talking to in their private conversation, only when they ask you to (« oublie que… »). Give the id (mp_…) of the line, or all: true when they ask you to forget all of them.",
      inputSchema: obj({ id: { type: "string", description: "The id (mp_…) of their line to remove" }, all: { type: "boolean", description: "Remove all of their lines (only when they ask for that)" } }),
    },
    activity: "remembering", label: "Forgetting a preference of this person",
    run: async (a, c: ToolContext) => {
      const who = speakerOf(c.bot, c.thread, c.origin);
      if (!who) return notHere;
      if (a.all === true) { const n = memberPrefs.clear(c.bot.id, who.userId); return { content: `Removed ${n} line(s).`, summary: `0/${PREF_MAX}` }; }
      const ok = typeof a.id === "string" && memberPrefs.remove(c.bot.id, who.userId, a.id);
      if (!ok) return { content: "No line of theirs has that id. Their lines are listed before their message.", isError: true, summary: "not found" };
      return { content: "Removed.", summary: `${memberPrefs.list(c.bot.id, who.userId).length}/${PREF_MAX}` };
    },
  },
];

// ── Routes ──────────────────────────────────────────────────────────────────

/** What a person of the workspace sees in « Ce que le bot sait de moi ». */
export interface AboutMe {
  prefs: MemberPref[];
  max: number;
  maxChars: number;
  ownerName: string;
  workspaceName: string;
  /** Private conversations: the lines are applied (in shared mode they are kept but not used). */
  applies: boolean;
  /** They may add and change lines (talk permission); anyone with access may read and delete their own. */
  canEdit: boolean;
  /** The owner gave the bot written instructions (their text is the owner's: not shown). */
  hasInstructions: boolean;
}
/** The owner's view: who has lines with their bot, and how many — never the text. */
export interface MemberPrefCounts { members: { userId: string; name: string; count: number }[] }

const guard = (fn: () => unknown) => { try { return fn(); } catch (e) { if (e instanceof PrefError) fail(e.status, e.message); throw e; } };

export function registerMemberPrefRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  /** A person of the workspace on a bot shared with them (the owner has the bot's memory instead). */
  const member = (c: Context<E>) => {
    const user = c.get("user") as UserRecord;
    const a = botAccess(user.id, c.req.param("id") ?? "");
    if (!a || !a.canView) return fail(404, "That bot does not exist.");
    if (a.owner) return fail(400, "This page is for the people the bot is shared with: as its owner, you manage its memory in its settings.");
    return { user, a };
  };
  const view = (user: UserRecord, a: NonNullable<ReturnType<typeof botAccess>>): AboutMe => ({
    prefs: memberPrefs.list(a.bot.id, user.id), max: PREF_MAX, maxChars: PREF_CHARS,
    ownerName: users.byId(a.bot.userId)?.name || "?", workspaceName: a.share?.workspaceName ?? "",
    applies: memberChatMode(a.bot.id) === "private", canEdit: a.canTalk, hasInstructions: !!a.bot.instructions?.trim(),
  });
  api.get("/bots/:id/about-me", (c) => { const { user, a } = member(c); return c.json(view(user, a)); });
  api.post("/bots/:id/about-me/prefs", async (c) => {
    const { user, a } = member(c);
    if (!a.canTalk) fail(403, "Your role in this workspace does not allow that.");
    const b = await body(c);
    guard(() => memberPrefs.add(a.bot.id, user.id, a.share?.workspaceId ?? null, b.text, "member"));
    return c.json(view(user, a));
  });
  api.put("/bots/:id/about-me/prefs/:prefId", async (c) => {
    const { user, a } = member(c);
    if (!memberPrefs.get(a.bot.id, user.id, c.req.param("prefId") ?? "")) fail(404, "That preference does not exist.");
    if (!a.canTalk) fail(403, "Your role in this workspace does not allow that.");
    const b = await body(c);
    guard(() => memberPrefs.update(a.bot.id, user.id, c.req.param("prefId") ?? "", b.text, "member"));
    return c.json(view(user, a));
  });
  api.delete("/bots/:id/about-me/prefs/:prefId", (c) => {
    const { user, a } = member(c);
    if (!memberPrefs.remove(a.bot.id, user.id, c.req.param("prefId") ?? "")) fail(404, "That preference does not exist.");
    return c.json(view(user, a));
  });
  api.delete("/bots/:id/about-me/prefs", (c) => {
    const { user, a } = member(c);
    memberPrefs.clear(a.bot.id, user.id);
    return c.json(view(user, a));
  });

  /** The bot's owner: counts per person, never the text. */
  const owned = (c: Context<E>) => {
    const user = c.get("user") as UserRecord;
    const a = botAccess(user.id, c.req.param("id") ?? "");
    if (!a?.owner || a.bot.kind !== "agent") return fail(404, "That bot does not exist.");
    return { user, bot: a.bot };
  };
  const counts = (bot: BotRecord): MemberPrefCounts => ({
    members: memberPrefs.counts(bot.id).map((r) => ({ ...r, name: users.byId(r.userId)?.name || "?" })).sort((x, y) => x.name.localeCompare(y.name)),
  });
  api.get("/bots/:id/member-prefs", (c) => { const { bot } = owned(c); return c.json(counts(bot)); });
  api.delete("/bots/:id/member-prefs/:uid", (c) => {
    const { user, bot } = owned(c);
    const n = memberPrefs.clear(bot.id, c.req.param("uid") ?? "");
    if (!n) fail(404, "That person has no preference with this bot.");
    audit(user.id, "account", `${bot.name}: ${n} personal preference(s) of ${clip(users.byId(c.req.param("uid") ?? "")?.name || "?", 60)} deleted`, bot.id);
    return c.json(counts(bot));
  });
}
