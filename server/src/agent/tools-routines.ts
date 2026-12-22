import { emit } from "../bus.js";
import { resolveInWorkspace } from "../computer.js";
import { isValidTimezone, parseCron } from "../cron.js";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import type { ToolSpec } from "../llm/types.js";
import { accounts as nativeAccounts } from "../native/accounts.js";
import { appOf } from "../native/vendors.js";
import { attachMission, missionConfig, parseMissionConfig } from "../routine-missions.js";
import { missionForCreate, missionTwinResult } from "../routine-mission-create.js";
import { setDelivery } from "../routinedelivery.js";
import { belowFloor, floorRefusalForBot, ROUTINE_FLOOR_MIN } from "../routinefloor.js";
import { describeRoutine, routines, type RoutineInput } from "../routines.js";
import { stripeFromTool } from "../stripetrigger.js";
import { schedule, unschedule, fireRoutine } from "../scheduler.js";
import { bots, rows, settings } from "../store.js";
import { checkinTimezone } from "../usagecaps.js";
import { fromOutside } from "./outsidemark.js";
import type { BuiltinTool, ToolContext } from "./tools.js";
import { offerUndo, undoText } from "./undoable.js";

// Native scheduled work stays on the existing routine store, scheduler, approvals and mission ledger.
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });
const int = (description: string) => ({ type: "integer", description });
const tool = (name: string, description: string, schema: ToolSpec["inputSchema"], rest: Omit<BuiltinTool, "spec">): BuiltinTool =>
  ({ spec: { name, description, inputSchema: schema }, ...rest });
const libraryPath = (p: string) => p.trim().replace(/^(~|\/root)\/files\//, "").replace(/^\.\//, "");

function announceRoutine(c: ToolContext, text: string) {
  rows.append(c.bot, { kind: "event", event: "routine", text });
  emit(c.user.id, { type: "routines", botId: c.bot.id });
}

function checkSchedule(scheduleExpr: string, tz: string, floor = true): string | null {
  try { parseCron(scheduleExpr); } catch (e) { return `Invalid schedule: ${(e as Error).message}.`; } if (floor && belowFloor(scheduleExpr)) return floorRefusalForBot(scheduleExpr); // L143 (routinefloor.ts)
  return isValidTimezone(tz) ? null : `Unknown timezone "${tz}". Use an IANA name such as Europe/Paris.`;
}

export const routineTools: BuiltinTool[] = [
  tool("routine_create",
    "Create a routine: an instruction you will carry out later without being asked. Kinds — 'cron' repeats on a schedule (use it for 'every N minutes' too), 'once' runs a single time, 'webhook' runs whenever an outside system calls its web address, 'stripe' runs on a Stripe event (stripe_event: payment succeeded, subscription_canceled, invoice_failed; min_amount and currency for 'only above X', e.g. 'if a customer pays more than 1,000 €' → payment, 1000, eur), 'watch' runs only when a web page, a file or a folder changes (checking costs nothing while nothing changes). With a built-in app account: 'email' runs once per new email matching `query`, 'slack' once per new Slack message in `channel` (or '@dm' for direct messages; mentions_only for mentions of the app), 'calendar' a few minutes (`lead_minutes`) before each event. For sustained work requested by the owner, use cron with mission_mode=continuous (until stopped) or monitor (ends_at is required). This is an actual persistent schedule, not an endless running model call.",
    obj({
      name: str("Short name"), prompt: str("What to do on each run, written as a complete instruction to yourself, in the user's language"),
      mission_mode: { type:"string", enum:["monitor","continuous"], description:"Optional owner-authorized durable mission using cron. Monitor reads and prepares only; continuous keeps working until stopped." },
      ends_at: str("For monitor: explicit end timestamp with offset, e.g. 2030-01-31T09:00:00+01:00; do not set for continuous"),
      run_now: {type:"boolean",description:"For a managed mission only: queue the first cycle immediately when the owner requested an immediate start; otherwise wait for the schedule."},
      kind: { type: "string", enum: ["cron", "once", "webhook", "watch", "email", "slack", "calendar", "stripe"] },
      stripe_event: { type: "string", enum: ["payment", "subscription_canceled", "invoice_failed"] }, min_amount: { type: "number", description: "For stripe: smallest amount that wakes you, in currency units (1000 = 1,000 €)" }, currency: str("For stripe: three-letter currency of min_amount, default eur"),
      account: str("For email, slack and calendar: the account's exact name, e.g. \"Gmail — perso\""),
      query: str("For email: which emails (Gmail search syntax; for Outlook words, from: and subject:). Empty: every new email in the inbox"),
      channel: str("For slack: #channel or channel id, or @dm"),
      mentions_only: { type: "boolean", description: "For slack: only messages that mention the app" },
      lead_minutes: int("For calendar: minutes before the event (1 to 1440, default 10)"),
      watch_url: str("For watch: a web address to check regularly; the routine runs when its content changes"),
      watch_file: str("For watch: instead of a web address, a file in your library to check"),
      watch_folder: str("For watch: instead of a web address or a file, a folder of your library (e.g. uploads/). The routine runs when new files arrive there (or a file is replaced), and the run gets their names"),
      every_minutes: int("For watch: minutes between checks (15 to 1440, default 30). For email, slack and calendar: 2 to 1440, default 5"),
      schedule: str("For cron: five fields — minute hour day-of-month month day-of-week, e.g. '0 9 * * 1-5'"),
      only_if_new: { type: "array", items: { type: "string" }, description: "For cron routines that wait for something new (a reply, a new email, a page change): the mail accounts (exact names) or web addresses to check first. When nothing changed since the last run, the run is skipped without calling the model. Not for reminders or summaries, which must run every time." },
      run_at: str("For once: ISO 8601 date and time with offset, e.g. 2030-01-31T09:00:00+01:00"),
      timezone: str("IANA timezone for cron schedules, e.g. Europe/Paris. Ask the user if you do not know it."),
    }, ["name", "prompt", "kind"]), {
    activity: "planning", label: "Setting up a routine", audited: true,
    gate: a => a.mission_mode !== undefined || a.ends_at !== undefined ? { key:"routine_mission_create", title:"Allow {bot} to schedule this continuing mission?", reason:"Approve the schedule and scope; external actions still need their own authorization", source:"Routines", vars:{ detail:JSON.stringify({name:a.name,mode:a.mission_mode,ends_at:a.ends_at,run_now:a.run_now,schedule:a.schedule,timezone:a.timezone,prompt:a.prompt}).slice(0,3000) }, note:"{detail}", strict:true, once:true } : null,
    run: async (a, c) => {
      // A routine cannot create routines (spec 07 A7): only work the user started can set one up.
      if (c.origin === "routine") return { content: "A routine cannot create other routines. Tell the user what you would set up, and let them ask for it.", isError: true };
      const kind = a.kind as "cron" | "once" | "webhook" | "watch" | "email" | "slack" | "calendar" | "stripe";
      const checked = missionForCreate(a, c, kind);
      if ("error" in checked) return { content: checked.error, isError: true };
      const mission = checked.mission;
      if (kind === "stripe") return stripeFromTool(a, c.bot.id); // « Paiement Stripe » (stripetrigger.ts): a signed webhook with its preset (a mission is cron only, refused above)
      if (kind === "email" || kind === "slack" || kind === "calendar") {
        const all = nativeAccounts.list(c.user.id);
        const acc = all.find((x) => x.name.toLowerCase() === String(a.account ?? "").trim().toLowerCase());
        const fits = all.filter((x) => appOf(x.app)?.triggers.includes(kind)).map((x) => x.name);
        if (!acc || !appOf(acc.app)!.triggers.includes(kind)) return { content: `Name the account exactly: one of ${fits.join(", ") || "(none connected — ask the user to connect one in Settings → Apps)"}.`, isError: true };
        if (kind === "slack" && !String(a.channel ?? "").trim()) return { content: "A slack routine needs channel (#name, id or @dm).", isError: true };
        const r = routines.create(c.bot.id, { name: String(a.name), prompt: String(a.prompt), trigger: kind, outside: fromOutside(c), native: { accountId: acc.id, query: String(a.query ?? "").trim(), channel: String(a.channel ?? "").trim(), mentionsOnly: !!a.mentions_only, leadMin: Math.min(1440, Math.max(1, Number(a.lead_minutes) || 10)), everyMin: Math.min(1440, Math.max(2, Number(a.every_minutes) || 5)) } });
        schedule(r.id);
        announceRoutine(c, tr(c.user.locale, "Routine created: {name} — {when}", { name: r.name, when: describeRoutine(r, c.user.locale) }));
        return { content: JSON.stringify({ id: r.id, when: describeRoutine(r) }), summary: r.name };
      }
      let watch: { kind: string; target: string; everyMin: number } | undefined;
      const tz = a.timezone ? String(a.timezone) : "UTC";
      let runAt: number | null = null;
      if (kind === "cron") {
        const problem = checkSchedule(String(a.schedule ?? ""), tz);
        if (problem) return { content: problem, isError: true };
      } else if (kind === "once") {
        if (!isValidTimezone(tz) || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(String(a.run_at ?? "")))
          return { content: "Use a valid time zone and an ISO date with UTC offset (or Z) for run_at.", isError: true };
        runAt = Date.parse(String(a.run_at ?? ""));
        if (!Number.isFinite(runAt) || runAt <= Date.now()) return { content: "run_at must be a valid date and time in the future.", isError: true };
      } else if (kind === "watch") {
        const everyMin = Math.min(1440, Math.max(ROUTINE_FLOOR_MIN, Number(a.every_minutes) || 30)); // L143 floor
        if (a.watch_url) {
          if (!/^https?:\/\//i.test(String(a.watch_url))) return { content: "watch_url must be an http(s) address.", isError: true };
          watch = { kind: "url", target: String(a.watch_url), everyMin };
        } else if (a.watch_file) watch = { kind: "file", target: libraryPath(String(a.watch_file)), everyMin };
        else if (a.watch_folder) {
          const target = libraryPath(String(a.watch_folder)).replace(/(?<!\/)\/+$/, "");
          try { resolveInWorkspace(c.bot.id, target); } catch (err) { return { content: `watch_folder: ${(err as Error).message}.`, isError: true }; }
          watch = { kind: "folder", target, everyMin };
        } else return { content: "A watch needs watch_url, watch_file or watch_folder.", isError: true };
      } else if (kind !== "webhook") return { content: "kind must be cron, once, webhook or watch.", isError: true };
      // "Only when something is new": the mail accounts or web addresses the routine waits for (cron routines only).
      const inputs: RoutineInput[] = [];
      if (kind === "cron" && Array.isArray(a.only_if_new)) {
        const all = nativeAccounts.list(c.user.id);
        for (const ref of a.only_if_new.map(String).slice(0, 5)) {
          if (/^https?:\/\//i.test(ref)) { inputs.push({ kind: "url", url: ref.trim() }); continue; }
          const acc = all.find((x) => x.name.toLowerCase() === ref.trim().toLowerCase());
          if (!acc || (acc.app !== "gmail" && acc.app !== "outlook")) return { content: `only_if_new takes mail accounts (${all.filter((x) => x.app === "gmail" || x.app === "outlook").map((x) => x.name).join(", ") || "none connected"}) or http(s) addresses; "${ref}" is neither.`, isError: true };
          inputs.push({ kind: "account", accountId: acc.id });
        }
      }
      // No duplicates: an identical routine already set up is kept instead of a copy.
      const twin = routines.twin(c.bot.id, { prompt: String(a.prompt), trigger: kind, schedule: kind === "cron" ? String(a.schedule) : "", timezone: tz, runAt, watchTarget: watch?.target });
      if (twin) return missionTwinResult(twin, mission);
      const make=()=>routines.create(c.bot.id, { name: String(a.name), prompt: String(a.prompt), trigger: kind, schedule: kind === "cron" ? String(a.schedule) : "", timezone: tz, runAt, watch, inputs, outside: fromOutside(c) });
      const r=mission?q.tx(()=>{const made=make();attachMission(made,c.bot.generation,mission);if(mission.mode==="monitor")setDelivery(made,{readOnly:true},c.user.locale);return made;}):make();
      schedule(r.id);
      const first=mission&&a.run_now===true?fireRoutine(r):undefined;
      const cost = r.projectedMonthlyUsd ? tr(c.user.locale, " · about {usd} $ a month", { usd: r.projectedMonthlyUsd.toFixed(2) }) : "";
      announceRoutine(c, tr(c.user.locale, "Routine created: {name} — {when}", { name: r.name, when: describeRoutine(r, c.user.locale) }) + (r.skipUnchanged ? tr(c.user.locale, " (skipped when nothing is new)") : "") + cost);
      return { content: JSON.stringify({ id: r.id, when: describeRoutine(r), mission:missionConfig(r.id), first_cycle:first, webhook_url: r.hookUrl ?? undefined, projected_monthly_usd: r.projectedMonthlyUsd ?? undefined, skips_when_unchanged: r.skipUnchanged || undefined, note: watch && Number(a.every_minutes) > 0 && Number(a.every_minutes) < ROUTINE_FLOOR_MIN ? `Checks were set to every ${ROUTINE_FLOOR_MIN} minutes, the minimum: tell the user.` : undefined }), summary: r.name };
    },
  }),
  tool("routine_list", "List your routines with their ids, schedules and state.", obj({}), {
    activity: "planning", label: "Checking routines",
    run: async (_a, c) => {
      const list = routines.forBot(c.bot.id);
      return { content: list.length ? JSON.stringify(list.map((r) => ({ id: r.id, name: r.name, when: describeRoutine(r), enabled: r.enabled, prompt: r.prompt, mission:missionConfig(r.id), webhook_url: r.hookUrl ?? undefined }))) : "You have no routines.", summary: `${list.length} routines` };
    },
  }),
  tool("routine_update", "Change one of your routines. Only the fields you pass are changed.",
    obj({ id: str("Routine id"), name: str("New name"), prompt: str("New instruction"), schedule: str("New five-field schedule"), timezone: str("New IANA timezone"), enabled: { type: "boolean", description: "Pause (false) or resume (true)" } }, ["id"]), {
    activity: "planning", label: "Updating a routine",
    run: async (a, c) => {
      const cur = routines.byId(String(a.id));
      if (!cur || cur.botId !== c.bot.id) return { content: "No routine of yours has that id.", isError: true };
      if (missionConfig(cur.id) && c.origin!=="user") return {content:"Only the owner may change this continuing mission.",isError:true};
      if (cur.trigger === "cron") {
        const problem = checkSchedule(a.schedule ?? cur.schedule, a.timezone ?? cur.timezone, a.schedule !== undefined); // an older frequent schedule is kept
        if (problem) return { content: problem, isError: true };
      }
      const r = routines.update(cur.id, { name: a.name, prompt: a.prompt, schedule: cur.trigger === "cron" ? a.schedule : undefined, timezone: a.timezone, enabled: typeof a.enabled === "boolean" ? a.enabled : undefined }, fromOutside(c))!;
      schedule(r.id); offerUndo(c.bot, { kind: "routine", ref: r.id, before: { name: cur.name, prompt: cur.prompt, schedule: cur.schedule, timezone: cur.timezone, enabled: cur.enabled }, text: undoText.routine(c.bot, r.name, cur.enabled && !r.enabled), thread: c.thread }); // L98
      announceRoutine(c, tr(c.user.locale, "Routine updated: {name} — {when}", { name: r.name, when: r.enabled ? describeRoutine(r, c.user.locale) : tr(c.user.locale, "paused") }));
      return { content: "Updated.", summary: r.name };
    },
  }),
  tool("routine_delete", "Delete one of your routines for good.", obj({ id: str("Routine id") }, ["id"]), {
    activity: "planning", label: "Removing a routine", audited: true,
    run: async (a, c) => {
      const cur = routines.byId(String(a.id));
      if (!cur || cur.botId !== c.bot.id) return { content: "No routine of yours has that id.", isError: true };
      unschedule(cur.id);
      routines.remove(cur.id);
      emit(c.user.id, { type: "routines", botId: c.bot.id });
      return { content: "Deleted.", summary: cur.name };
    },
  }),
  tool("checkins_set", "Turn proactive check-ins on or off and set their times. Only the user's main bot performs check-ins. Ask for the timezone if you do not know it.",
    obj({ enabled: { type: "boolean" }, times: { type: "array", items: { type: "string" }, description: "Local times as HH:MM, 24-hour, at most 6" }, timezone: str("IANA timezone") }, ["enabled"]), {
    activity: "planning", label: "Adjusting check-ins",
    run: async (a, c) => {
      const cur = settings.checkins(c.user.id);
      if (a.timezone && !isValidTimezone(String(a.timezone))) return { content: `Unknown timezone "${a.timezone}".`, isError: true };
      const times = Array.isArray(a.times) ? a.times.filter((t: unknown) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).slice(0, 6) : cur.times;
      const next = { ...cur, enabled: !!a.enabled, times: times.length ? times : cur.times, timezone: a.timezone ? String(a.timezone) : checkinTimezone(c.user.id) };
      settings.saveCheckins(c.user.id, next);
      const text = next.enabled ? `Check-ins at ${next.times.join(", ")} (${next.timezone})` : "Check-ins off";
      return { content: text, summary: text };
    },
  }),
];
