import type { ToolSpec } from "../llm/types.js";
import { netGate } from "../netpolicy.js";
import { bots, clip } from "../store.js";
import type { BuiltinTool, ToolContext } from "../agent/tools.js";
import { meetingLink, PLATFORM_LABEL } from "./links.js";
import { guestNameFor, meetings, meetingSettings, MAX_MINUTES, MIN_MINUTES } from "./session.js";
import { PLAN_FEATURE_REFUSAL } from "../hosted.js";
import { findMeetings, meetingsAllowed, readTime, scheduled, SOON_MS, whenText } from "./schedule.js";

/**
 * L177 — the meeting bot's tools (session.ts). meeting_join always shows the owner an approval card with the exact
 * link, the guest name and the consent warning (strict, once: an earlier « always » never skips it), and runs only in
 * a turn the owner started themselves (not a routine, an email, a webhook, another bot, the Bot API or a workspace
 * member). It starts the meeting in the background and returns at once; the notes come later in this conversation.
 * V1-020 (schedule.ts): with `at`, the card shows the time and the join is kept for then; meeting_find takes the link
 * out of the owner's calendar; meeting_scheduled lists and cancels the joins that wait. The plan's « réunions » switch
 * is checked on every join (now, and again when a later one starts).
 */
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const OWNER_ORIGINS = new Set(["user", "resume", undefined]);

function onlyOwner(c: ToolContext): string | null {
  if (c.user.id !== c.bot.userId || !OWNER_ORIGINS.has(c.origin)) return "Only your owner can send you to a meeting, by asking you in this chat (or with the Meeting button). Do not try another way.";
  return null;
}

/** A later time given to meeting_join: null (now, or within 2 minutes), "bad", or the time. */
function laterTime(raw: unknown): number | null | "bad" {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const t = readTime(raw);
  if ("error" in t) return "bad";
  return t.at - Date.now() <= SOON_MS ? null : t.at;
}

export const meetingBotTools: BuiltinTool[] = [
  {
    spec: {
      name: "meeting_join",
      description: "Join an online meeting (Google Meet, Zoom, Microsoft Teams, Jitsi) as a muted guest that takes notes, when your owner gives you the link (or meeting_find found it) and asks — now, or later with `at` (« à 14 h »). You announce yourself in the meeting chat, leave on any refusal, never sign in and never speak. The owner approves a card first. Returns at once; the notes and action items are posted here when you leave. Use meeting_leave to leave earlier.",
      inputSchema: obj({ url: { type: "string", description: "The meeting link the owner gave (or meeting_find found), exactly" }, at: { type: "string", description: "Join later, at this time: ISO 8601 with the owner's offset, e.g. 2030-01-31T14:00:00+01:00 (the meeting's start). Leave empty to join now" }, title: { type: "string", description: "The meeting's name, when known (shown to the owner)" }, max_minutes: { type: "integer", description: `Longest stay in minutes (${MIN_MINUTES}–${MAX_MINUTES}); default: the owner's setting` }, allow_paid: { type: "boolean", description: "Allow a paid speech-to-text for this meeting (shown on the card)" } }, ["url"]),
    },
    activity: "computer", label: "Joining a meeting", group: "computer", audited: true,
    gate: (a, ctx) => {
      const link = meetingLink(a.url);
      const bot = bots.byId(ctx.botId);
      if (!link.ok || !bot) return null; // the tool explains
      const minutes = Number.isInteger(a.max_minutes) ? Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, a.max_minutes)) : meetingSettings.get(bot.id).maxMinutes;
      const later = laterTime(a.at);
      if (later === "bad") return null; // the tool explains
      return {
        key: "meeting_join", strict: true, once: true, source: "Meeting",
        vars: { url: clip(link.url, 300), meeting: PLATFORM_LABEL[link.platform], name: guestNameFor(bot), minutes: String(minutes), when: later ? whenText(bot.userId, later) : "" },
        title: later ? "Send {bot} into this {meeting} meeting on {when} to take notes? {url}" : "Send {bot} into this {meeting} meeting to take notes? {url}",
        reason: later ? "join the {meeting} meeting {url} on {when}" : "join the {meeting} meeting {url}",
        note: `It joins as a guest named « {name} », announces itself in the meeting chat, stays muted, never signs in, and leaves on any refusal or after {minutes} min.${a.allow_paid === true ? " Paid transcription is allowed for this meeting." : ""} Local laws may require everyone's consent before recording: tell the participants.`,
      };
    },
    run: async (a, c) => {
      const refused = onlyOwner(c);
      if (refused) return { content: refused, isError: true, summary: "owner only" };
      if (!meetingsAllowed(c.user.id)) return { content: PLAN_FEATURE_REFUSAL.meetings, isError: true, summary: "plan" };
      const link = meetingLink(a.url);
      if (!link.ok) return { content: link.error, isError: true, summary: "link refused" };
      const net = netGate(c.bot, link.url, "meeting_join");
      if (net) return { content: net, isError: true, summary: "network" };
      const later = laterTime(a.at);
      if (later === "bad") { const t = readTime(a.at); return { content: "error" in t ? t.error : "Bad time.", isError: true, summary: "time" }; }
      if (later) {
        const p = scheduled.add(c.bot, { platform: link.platform, url: link.url, at: later, title: typeof a.title === "string" ? a.title : "", thread: c.thread, maxMinutes: Number.isInteger(a.max_minutes) ? a.max_minutes : undefined, allowPaid: a.allow_paid === true });
        if (typeof p === "string") return { content: p, isError: true, summary: "not planned" };
        return { content: `Planned: you will join the ${PLATFORM_LABEL[link.platform]} meeting on ${whenText(c.user.id, later, "en")} (id ${p.id}). You will say so here when you join, then post the notes. The owner can cancel it in the Meeting dialog or by asking you (meeting_scheduled). Tell them in one short sentence, with the time, and remind them that local laws may require everyone's consent.`, summary: PLATFORM_LABEL[link.platform] };
      }
      const s = meetings.start(c.bot, { platform: link.platform, url: link.url, thread: c.thread, maxMinutes: Number.isInteger(a.max_minutes) ? a.max_minutes : undefined, allowPaid: a.allow_paid === true });
      if (typeof s === "string") return { content: s, isError: true, summary: "not started" };
      return { content: `Joining the ${PLATFORM_LABEL[link.platform]} meeting as « ${s.guestName} » (at most ${s.maxMinutes} min). You will post the status and, at the end, the notes in this conversation by yourself: do not wait or poll. Tell the owner in one short sentence, and remind them that local laws may require everyone's consent.`, summary: PLATFORM_LABEL[link.platform] };
    },
  },
  {
    spec: {
      name: "meeting_find",
      description: "Find a meeting in your owner's connected calendars (Google Calendar, Outlook) by its time and/or words of its title, with its meeting link, when the owner asks you to join a meeting without giving the link (« rejoins ma réunion de 14 h »). If several events match, ask the owner which one; then call meeting_join with its link and `at` = its start.",
      inputSchema: obj({ at: { type: "string", description: "Around this time: ISO 8601 with the owner's offset" }, query: { type: "string", description: "Words of the meeting's title" } }),
    },
    activity: "computer", label: "Looking for the meeting in the calendar", group: "computer", outside: true,
    run: async (a, c) => {
      const refused = onlyOwner(c);
      if (refused) return { content: refused, isError: true, summary: "owner only" };
      if (c.bot.disabledTools.includes("apps")) return { content: "Your apps are switched off: you cannot read the calendar. Ask the owner for the meeting link.", isError: true, summary: "apps off" };
      let at: number | undefined;
      if (a.at) { const t = readTime(a.at); if ("error" in t) return { content: t.error, isError: true, summary: "time" }; at = t.at; }
      const r = await findMeetings(c.bot, { query: typeof a.query === "string" ? a.query : "", at });
      if (!r.accounts) return { content: "No calendar is connected (Google Calendar or Outlook, in Apps). Ask the owner for the meeting link.", summary: "no calendar" };
      const errs = r.errors.length ? `\nCould not read: ${r.errors.join("; ")}` : "";
      const without = r.noLink ? `\n${r.noLink} matching event(s) have no Google Meet, Zoom, Teams or Jitsi link.` : "";
      if (!r.matches.length) return { content: `No matching event with a meeting link.${without}${errs} Ask the owner for the link.`, summary: "none" };
      const lines = r.matches.map((m, i) => `${i + 1}. ${m.title || "(no title)"} — starts ${new Date(m.start).toISOString()} (${whenText(c.user.id, m.start, "en")}) — ${PLATFORM_LABEL[m.platform!]} ${m.url} [${m.account}]`);
      const next = r.matches.length > 1 ? "Several events match: ask the owner which one (by its title and time), then call meeting_join with its link and at = its start." : "Call meeting_join with this link and at = its start (or no `at` if it has already started).";
      return { content: `${lines.join("\n")}${without}${errs}\n${next}`, summary: `${r.matches.length}` };
    },
  },
  {
    spec: { name: "meeting_scheduled", description: "List the meetings you will join later, or cancel one (when your owner asks).", inputSchema: obj({ cancel: { type: "string", description: "The id of the planned meeting to cancel" } }) },
    activity: "computer", label: "Planned meetings", group: "computer",
    run: async (a, c) => {
      const refused = onlyOwner(c);
      if (refused) return { content: refused, isError: true, summary: "owner only" };
      if (a.cancel) {
        const ok = scheduled.get(c.user.id, String(a.cancel))?.botId === c.bot.id && scheduled.cancel(c.user.id, String(a.cancel));
        return ok ? { content: "Cancelled: you will not join that meeting.", summary: "cancelled" } : { content: "There is no such planned meeting.", isError: true, summary: "not found" };
      }
      const list = scheduled.waiting(c.bot.id);
      return { content: list.length ? list.map((p) => `- id ${p.id} · ${whenText(c.user.id, p.at, "en")} · ${p.title || PLATFORM_LABEL[p.platform]} · ${p.url}`).join("\n") : "No meeting planned.", summary: `${list.length}` };
    },
  },
  {
    spec: { name: "meeting_leave", description: "Leave the online meeting you are in (when your owner asks). Your notes are then posted here.", inputSchema: obj({}) },
    activity: "computer", label: "Leaving the meeting", group: "computer",
    run: async (_a, c) => {
      const refused = onlyOwner(c);
      if (refused) return { content: refused, isError: true, summary: "owner only" };
      const s = meetings.active(c.bot.id);
      if (!s || !meetings.leave(c.user.id, s.id)) return { content: "You are not in a meeting.", summary: "not in a meeting" };
      return { content: "Leaving the meeting now. The notes will be posted here in a moment.", summary: "leaving" };
    },
  },
];
