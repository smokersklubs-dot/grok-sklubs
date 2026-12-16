import type { Context, Hono } from "hono";
import { publicJobs, stopJob } from "./jobs.js";
import { nativeTerminal, terminalSshProfiles } from "./native-terminal.js";
import { workspaceOf } from "./computer.js";
import { fail } from "./routeinput.js";
import { audit, type BotRecord, type UserRecord } from "./store.js";

type Env={Variables:{user:UserRecord}};
export function registerComputerJobRoutes(api:Hono<Env>,ownAgent:(c:Context<Env>)=>BotRecord){
  /** Background jobs on the bot's computer (jobs.ts), for its computer panel, and the Stop button there. */
  api.get("/bots/:id/jobs", (c) => c.json({ jobs: publicJobs(ownAgent(c).id) }));
  api.get("/bots/:id/terminals", async c => { c.header("Cache-Control", "no-store"); return c.json(await nativeTerminal(ownAgent(c), "list")); });
  api.post("/bots/:id/terminals", async c => c.json(await nativeTerminal(ownAgent(c), "create")));
  api.get("/bots/:id/terminal-ssh-profiles", c => { c.header("Cache-Control", "no-store"); return c.json({profiles:terminalSshProfiles(ownAgent(c))}); });
  api.post("/bots/:id/terminals/ssh", async c => { const bot=ownAgent(c); const b=await c.req.json().catch(()=>null); if(!b||typeof b.profile!=="string")return fail(400,"SSH profile required."); return c.json(await nativeTerminal(bot,"create","",b.profile)); });
  api.get("/bots/:id/terminals/:terminalId", async c => { c.header("Cache-Control", "no-store"); return c.json(await nativeTerminal(ownAgent(c), "capture", c.req.param("terminalId"))); });
  api.post("/bots/:id/terminals/:terminalId/input", async c => c.json(await nativeTerminal(ownAgent(c), "input", c.req.param("terminalId"), await c.req.json().catch(() => null))));
  api.delete("/bots/:id/terminals/:terminalId", async c => c.json(await nativeTerminal(ownAgent(c), "close", c.req.param("terminalId"))));
  api.post("/bots/:id/jobs/:jobId/stop", async (c) => {
    const bot = ownAgent(c);
    try { await stopJob(bot, workspaceOf(bot.id), c.req.param("jobId"), "stopped by you"); }
    catch (err) { return fail(404, (err as Error).message); }
    audit(bot.userId, "computer", `${bot.name}: background job ${c.req.param("jobId")} stopped`, bot.id);
    return c.json({ jobs: publicJobs(bot.id) });
  });
}
