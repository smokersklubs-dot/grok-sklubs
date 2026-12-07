/**
 * F18 hard block (docs/STUDIO-VIDEO.md): while a studio plan waits for the owner's approval, no paid generation made
 * for that video may start. The bot's tools that spend money (image_generate, image_edit, video_generate on a paid
 * service or on the owner's Higgsfield credits) ask here first, before any price card or reservation.
 *
 * A request is « for a studio project » when:
 *  - the bot names the project (`studio_project`: the artifact-video-… name), or
 *  - the bot's studio project saved most recently (by the bot or by the owner's editor) was saved within the last
 *    RECENT_MS: the conversation is about that video. The bot cannot opt out of this one: only the owner's
 *    « Valider le scénario » in the studio lifts the block (studioplantools.ts, owner-only route).
 * Free generations (the owner's own GPU with Wan2GP) and paid tools away from a pending plan are not affected.
 *
 * The check reads the stored studio.json as it is (not the checked story), so a project that would not validate
 * any more (a deleted picture) still keeps its plan's block.
 */
import { q } from "./db.js";
import { pageFiles } from "./pagefiles.js";

export const RECENT_MS = 2 * 3600_000;
const projectName = /^artifact-video-[a-f0-9-]{36}$/;

/** The plan status stored in a project ("pending", "approved"), or null when it has none. */
function planStatus(botId: string, path: string): string | null {
  const raw = pageFiles.get(botId, path, "studio.json");
  if (!raw) return null;
  try {
    const status = (JSON.parse(raw) as { plan?: { status?: unknown } })?.plan?.status;
    return typeof status === "string" ? status : null;
  } catch { return null; }
}

/** The bot's studio project saved most recently, when it was saved within `RECENT_MS`. */
function recentProject(botId: string, now = Date.now()): string | null {
  const row = q.get<{ path: string; at: number }>(
    "SELECT path, MAX(created_at) AS at FROM page_versions WHERE bot_id = ? AND path LIKE 'artifacts/artifact-video-%' GROUP BY path ORDER BY at DESC LIMIT 1",
    botId);
  return row && now - row.at <= RECENT_MS ? row.path : null;
}

export interface PlanBlock { project: string; message: string }

/**
 * The pending plan that blocks a paid generation for this bot, or null. `named` is the project the bot said the
 * generation is for (optional; an unknown name is ignored and the recent project still counts).
 */
export function pendingPlanBlock(botId: string, named?: unknown, now = Date.now()): PlanBlock | null {
  const paths = new Set<string>();
  if (typeof named === "string" && projectName.test(named.trim())) paths.add("artifacts/" + named.trim() + ".html");
  const recent = recentProject(botId, now);
  if (recent) paths.add(recent);
  for (const path of paths) {
    if (planStatus(botId, path) !== "pending") continue;
    const project = path.slice("artifacts/".length, -".html".length);
    return {
      project,
      message: `Refused, nothing was made or charged: the video plan of ${project} is waiting for the owner's approval. ` +
        "No paid picture or video may be made for it before that. Tell the owner in their language, in these words: " +
        "« Valide d'abord le scénario : dans le studio, onglet Scénario, touche « Valider le scénario ». Ensuite je pourrai créer les images payantes. » " +
        "Meanwhile you may keep working with free steps (their own media, drawn templates, video_studio_plan_revise). Do not retry before video_studio_plan_status says approved.",
    };
  }
  return null;
}
