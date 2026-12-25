import type { Context, Hono } from "hono";
import { publicJobs, stopJob, ownerJobOutput } from "./jobs.js";
import { registerNativeTerminalRoutes } from "./native-terminal-routes.js";
import { workspaceOf } from "./computer.js";
import { fail } from "./routeinput.js";
import { audit, type BotRecord, type UserRecord } from "./store.js";

type Env={Variables:{user:UserRecord}};
export function registerComputerJobRoutes(api:Hono<Env>,ownAgent:(c:Context<Env>)=>BotRecord){
  /** Background jobs on the bot's computer (jobs.ts), for its computer panel, and the Stop button there. */
  api.get("/bots/:id/jobs", (c) => c.json({ jobs: publicJobs(ownAgent(c).id) }));
  registerNativeTerminalRoutes(api, ownAgent);
  api.get("/bots/:id/jobs/:jobId/output", async c => {
    c.header("Cache-Control", "private, no-store");
    const result = await ownerJobOutput(ownAgent(c), c.req.param("jobId"));
    if (!result) return fail(404, "Job does not exist.");
    return c.json(result);
  });
  api.post("/bots/:id/jobs/:jobId/stop", async (c) => {
    const bot = ownAgent(c);
    try { await stopJob(bot, workspaceOf(bot.id), c.req.param("jobId"), "stopped by you"); }
    catch (err) { return fail(404, (err as Error).message); }
    audit(bot.userId, "computer", `${bot.name}: background job ${c.req.param("jobId")} stopped`, bot.id);
    return c.json({ jobs: publicJobs(bot.id) });
  });
}
