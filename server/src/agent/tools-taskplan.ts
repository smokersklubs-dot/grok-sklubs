import { q } from "../db.js";
import { emit } from "../bus.js";
import { canUpdateTask, event } from "../tasktracking.js";
import { markOwnerPlan, parseMoment, planOf, PLAN_HORIZON, setSlot, slotProblem } from "../taskplan.js";
import { now } from "../store.js";
import type { BuiltinTool } from "./tools.js";

/** Planning tracked tasks (taskplan.ts): a due date and a time slot per task, kept in the user's task list.
 * Re-planning moves only what the bot planned: a date or slot the owner changed stays as the owner set it. */
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
const moment = { type: "string", description: "ISO 8601 date-time with its offset, e.g. 2027-01-12T18:00:00+01:00" };

export const taskPlanTools: BuiltinTool[] = [
  {
    spec: {
      name: "task_schedule",
      description: "Plan one of your tracked tasks (from task_add): its due date and/or the time slot when it is meant to be done. Use it to build a schedule the user keeps in their task list, and to re-plan when their availability changes. A task whose plan the owner changed is locked: leave it as it is and tell them if it conflicts.",
      inputSchema: { type: "object", properties: {
        id: { type: "string", description: "Task id" },
        due: { ...moment, description: "Due date (ISO 8601 with offset). Empty string removes it." },
        starts_at: { ...moment, description: "Start of the slot (ISO 8601 with offset)" },
        ends_at: { ...moment, description: "End of the slot (ISO 8601 with offset)" },
        clear_slot: { type: "boolean", description: "Remove the slot" },
      }, required: ["id"] },
    },
    activity: "planning", label: "Planning a task",
    run: async (a, c) => {
      const id = String(a.id ?? "");
      const task = q.get<{ bot_id: string; title: string }>("SELECT bot_id,title FROM tasks WHERE id=?", id);
      if (!task || task.bot_id !== c.bot.id || !canUpdateTask(id, c.bot, c.thread ?? 0)) return { content: "No task of yours has that id.", isError: true };
      const cur = planOf(id);
      if (cur.ownerAt) return { content: "The owner set this task's plan themselves: it stays as it is. If it conflicts with the new plan, tell them.", isError: true };
      const at = now();
      const due = parseMoment(a.due), start = parseMoment(a.starts_at), end = parseMoment(a.ends_at);
      if (due === "invalid" || start === "invalid" || end === "invalid") return { content: "Dates must be ISO 8601 with their offset, e.g. 2027-01-12T18:00:00+01:00.", isError: true };
      if (due !== null && (due < at - 30_000 || due > at + PLAN_HORIZON)) return { content: "Check the due date.", isError: true };
      const touchSlot = a.clear_slot === true || start !== null || end !== null;
      const slot = a.clear_slot === true ? { start: null, end: null } : { start, end };
      const problem = touchSlot ? slotProblem(slot.start, slot.end, at) : null;
      if (problem) return { content: problem, isError: true };
      const touchDue = a.due !== undefined;
      if (!touchDue && !touchSlot) return { content: "Give a due date, a slot, or clear_slot.", isError: true };
      q.tx(() => {
        q.run("INSERT OR IGNORE INTO task_continuity(task,generation,thread) VALUES (?,?,?)", id, c.bot.generation, c.thread ?? 0);
        if (touchDue) q.run("UPDATE task_continuity SET deadline=?,draft=NULL,rev=rev+1 WHERE task=?", due, id);
        if (touchSlot) setSlot(id, slot.start, slot.end, false, at);
        event(id, "plan", [touchDue && `due ${iso(due) ?? "none"}`, touchSlot && `slot ${iso(slot.start) ?? "none"}–${iso(slot.end) ?? ""}`].filter(Boolean).join(" · "), null, at);
      });
      emit(c.user.id, { type: "tasks", botId: c.bot.id });
      return { content: "Planned.", summary: task.title };
    },
  },
  {
    spec: {
      name: "task_plan_list",
      description: "List your open tracked tasks with their due date, time slot, and whether the owner locked their plan (owner_set). Read it before re-planning.",
      inputSchema: { type: "object", properties: {}, required: [] },
    },
    activity: "reading", label: "Reading the task plan", parallel: true,
    run: async (_a, c) => {
      const rows = q.all<{ id: string; title: string; state: string; deadline: number | null; starts_at: number | null; ends_at: number | null; owner_at: number | null }>(
        `SELECT t.id,t.title,t.state,c.deadline,p.starts_at,p.ends_at,p.owner_at FROM tasks t
         LEFT JOIN task_continuity c ON c.task=t.id LEFT JOIN task_plan p ON p.task=t.id
         WHERE t.bot_id=? AND t.state!='done' AND (c.generation IS NULL OR c.generation=?)
         ORDER BY coalesce(p.starts_at,c.deadline,9e15),t.updated_at LIMIT 100`, c.bot.id, c.bot.generation);
      if (!rows.length) return { content: "You have no open tracked tasks.", summary: "0" };
      return {
        content: JSON.stringify(rows.map((r) => ({ id: r.id, title: r.title, state: r.state, due: iso(r.deadline), starts_at: iso(r.starts_at), ends_at: iso(r.ends_at), owner_set: !!r.owner_at || undefined }))),
        summary: `${rows.length}`,
      };
    },
  },
];

