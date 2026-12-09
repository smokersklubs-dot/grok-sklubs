/**
 * Spec 09, V1-032 / V1-033 / V1-034: the routes of the team brief, the follow-ups and the questions to a named person
 * (docs/API.md, « Fiche de l'équipe »). Every route needs a membership of the workspace: anyone else gets the same 404 as
 * for a workspace that does not exist.
 *   GET  /workspaces/:wid/brief                        → TeamBriefView (every member, viewers too)
 *   PUT  /workspaces/:wid/brief { text }               → { brief, masked } (owner and admins; plan « bots partagés »)
 *   GET  /workspaces/:wid/brief/versions/:id           → { version, text, at, authorName } (every member)
 *   PUT  /workspaces/:wid/followup { enabled?, days? } → FollowUpSettings (owner and admins)
 *   GET  /workspaces/:wid/followup/tasks               → { tasks: FollowedTask[] } (the caller's own tasks only)
 *   PUT  /workspaces/:wid/followup/tasks/:taskId { userId | null } → { tasks } (the task's owner only)
 *   GET  /workspaces/:wid/questions                    → { questions: TeamQuestion[] } (asked to the caller only)
 *   POST /workspaces/:wid/questions/:qid/answer { answer } → { question } (the person asked only)
 */
import type { Hono } from "hono";
import { body } from "./routeinput.js";
import type { UserRecord } from "./store.js";
import { teamQuestions } from "./teamask.js";
import { teamBrief } from "./teambrief.js";
import { followedTasks, setAssignee, startFollowUps } from "./teamfollowup.js";
import { registerTeamWatchRoutes } from "./teamwatch.js";

export function registerTeamBriefRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  startFollowUps();
  registerTeamWatchRoutes(api); // V1-030 « Alertes de projet » (teamwatch.ts)
  api.get("/workspaces/:wid/brief", (c) => c.json(teamBrief.view(c.get("user").id, c.req.param("wid"))));
  api.put("/workspaces/:wid/brief", async (c) => c.json(teamBrief.save(c.get("user").id, c.req.param("wid"), (await body(c)).text)));
  api.get("/workspaces/:wid/brief/versions/:id", (c) => c.json(teamBrief.version(c.get("user").id, c.req.param("wid"), Number(c.req.param("id")))));
  api.put("/workspaces/:wid/followup", async (c) => c.json(teamBrief.setFollowUp(c.get("user").id, c.req.param("wid"), await body(c))));
  api.get("/workspaces/:wid/followup/tasks", (c) => c.json({ tasks: followedTasks(c.get("user").id, c.req.param("wid")) }));
  api.put("/workspaces/:wid/followup/tasks/:taskId", async (c) => c.json({ tasks: setAssignee(c.get("user").id, c.req.param("wid"), c.req.param("taskId"), (await body(c)).userId) }));
  api.get("/workspaces/:wid/questions", (c) => c.json({ questions: teamQuestions.list(c.get("user").id, c.req.param("wid")) }));
  api.post("/workspaces/:wid/questions/:qid/answer", async (c) => c.json({ question: await teamQuestions.answer(c.get("user").id, c.req.param("wid"), c.req.param("qid"), (await body(c)).answer) }));
}
