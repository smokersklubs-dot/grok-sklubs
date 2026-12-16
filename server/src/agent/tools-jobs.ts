import type { BuiltinTool } from "./tools.js";
import type { ToolSpec } from "../llm/types.js";
import { jobLine, jobOutput, jobs, stopJob } from "../jobs.js";
import { workspaceOf, teamEnabledFor, readsTeamFolder } from "../computer.js";
import { clip } from "../store.js";
import { tr } from "../i18n.js";
import { readsKeptOutput } from "./tool-output-path.js";
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });
const int = (description: string) => ({ type: "integer", description });
const tool = (name: string, description: string, inputSchema: ToolSpec["inputSchema"], rest: Omit<BuiltinTool,"spec">): BuiltinTool => ({spec:{name,description,inputSchema},...rest});

/** Background jobs on the bot's own Linux computer (jobs.ts): started by shell_run. */
export const jobTools: BuiltinTool[] = [
  tool("job_output", "Check a background job started by shell_run: its state, exit code once it ended, how long it ran, and the end of its output. wait_seconds: wait up to that long for it to end first (at most 290).", obj({ id: str("The job's id, e.g. j1a2b3c4d5"), wait_seconds: int("Wait up to this many seconds for it to end (default 0)") }, ["id"]), {
    activity: "shell", label: "Checking a background job", parallel: true, detail: (a) => String(a.id ?? ""),
    run: async (a, c) => {
      let r: Awaited<ReturnType<typeof jobOutput>>;
      try { r = await jobOutput(c.bot, workspaceOf(c.bot.id), String(a.id ?? "").trim(), Math.min(290, Math.max(0, Number(a.wait_seconds) || 0)), c.signal); }
      catch (err) { return { content: (err as Error).message, isError: true, summary: "no such job" }; }
      const j = r.job;
      const head = j.status === "running" ? `[Background job ${j.id} — \`${clip(j.command, 200)}\` — still running after ${Math.round((Date.now() - j.startedAt) / 60_000)} min. Output so far: ${r.size} bytes in ${j.log}]` : jobLine({ id: j.id, command: j.command, status: j.status, exit_code: j.exitCode, started_at: j.startedAt, ended_at: j.endedAt, note: j.note }, "");
      const outside = (teamEnabledFor(c.bot) && readsTeamFolder(j.command)) || readsKeptOutput(j.command);
      return { content: `${head}\nEnd of its output:\n${r.tail.trim() || "(no output yet)"}${r.size > 8000 ? `\n(Only the end is shown; read more of ${j.log} with shell_run.)` : ""}`, summary: j.status === "running" ? tr(c.user.locale, "still running") : j.exitCode !== null ? `exit ${j.exitCode}` : tr(c.user.locale, j.status), ...(outside ? { outside: true } : {}) };
    },
  }),
  tool("job_stop", "Stop a background job started by shell_run (the whole command and what it started).", obj({ id: str("The job's id") }, ["id"]), {
    activity: "shell", label: "Stopping a background job", audited: true, detail: (a) => String(a.id ?? ""),
    run: async (a, c) => {
      try {
        const j = await stopJob(c.bot, workspaceOf(c.bot.id), String(a.id ?? "").trim());
        return { content: j.status === "stopped" ? `Stopped job ${j.id}.` : `Job ${j.id} had already ended (${j.status}).`, summary: j.id };
      } catch (err) { return { content: (err as Error).message, isError: true, summary: "no such job" }; }
    },
  }),
  tool("job_list", "List your background jobs (running and recently ended) with their ids and states.", obj({}), {
    activity: "shell", label: "Listing background jobs", parallel: true,
    run: async (_a, c) => {
      const list = jobs.forBot(c.bot.id, 15);
      return { content: list.length ? list.map((j) => `${j.id} · ${j.status}${j.exitCode !== null ? ` (exit ${j.exitCode})` : ""} · ${clip(j.command, 120)}`).join("\n") : "You have no background jobs.", summary: `${list.length}` };
    },
  }),
];

