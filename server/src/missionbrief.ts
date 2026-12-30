import { config } from "./config.js";
import { bots, users } from "./store.js";
import { languageName } from "./clientshared/locales.js";
import { workPathOf } from "./clientshared/workpaths.js";
import { missionRow, type MissionRow } from "./missionroutes.js";
import { missionResultExists } from "./agent/missionproof.js";
import { promisesText } from "./missionpromises.js";

/** The idempotency key of a launch: one per mission and responsible bot. */
export const launchRef = (botId: string): string => `mission-launch:${botId}`;

/** What the bot is told in its first round (English like every brief; the owner's language is asked at the end). */
export function missionBrief(m: Pick<MissionRow, "id" | "title" | "goal" | "helpers" | "deadline" | "budget_usd" | "approvals">, owner: string): string {
  const loc = users.localeOf(owner);
  const helpers = (() => { try { return (JSON.parse(m.helpers) as unknown[]).filter((h): h is string => typeof h === "string"); } catch { return []; } })();
  // A queued launch can resume after the owner has deleted an attachment.
  const current = missionRow(m.id);
  const proofState = current?.user_id === owner ? promisesText(m.id,
    link => missionResultExists(current, current.bot_id ?? "", helpers, link)) : "";
  const constraints = [
    m.deadline != null ? `- Deadline: ${new Date(m.deadline).toISOString()}` : "",
    m.budget_usd != null ? `- Budget: at most ${m.budget_usd} USD` : "",
    m.approvals === "ask_first" ? "- Ask the owner before every action with an effect outside (send, publish, pay, delete)." : "",
    helpers.length ? `- Helpers: ${helpers.map((h) => bots.byId(h)?.name ?? h).join(", ")}` : "",
  ].filter(Boolean);
  return [
    `[Mission “${m.title}” (id ${m.id}) — entrusted to you by the owner]`,
    `Mission page: ${config.publicUrl}${workPathOf({ kind: "mission", missionId: m.id })}`,
    m.goal ? `What done looks like:\n${m.goal}` : "",
    constraints.length ? `Constraints:\n${constraints.join("\n")}` : "",
    proofState ? `Promises to prove (each needs its own proof before "done": mission_update with keep {promiseId, kind, ref}):\n${proofState}` : "",
    `Report on the mission as you go with mission_update (missionId ${m.id}): progress and its note; status "done" with what you produced and where, or "blocked" with the reason.`,
    "Before marking the goal complete, use mission_update status done with a verifiable result, and back every promise with current proof. A report alone does not close the goal. If an earlier result is missing, recheck it before retrying; reopen the mission if needed. If you cannot finish, mark the goal blocked with the reason.",
    loc && loc !== "en" ? `Answer the owner in ${languageName(loc)}.` : "",
  ].filter(Boolean).join("\n\n");
}
