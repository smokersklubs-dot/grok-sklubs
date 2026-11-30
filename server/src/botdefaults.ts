import type { Autonomy } from "./shared.js";

/**
 * The ONE place that says how autonomous a bot is when it is created. Every creation path takes its value from here.
 *
 * Owner decision (22/11/2026): a bot created from now on is "balanced" by default — it does safe actions alone (with
 * Undo where an undo exists) and asks for the rest; the deterministic floor (authorize.ts: payments, deletions, new
 * recipients… always ask) is unchanged. The creation form offers the choice plainly. Existing bots keep their setting
 * (nothing stored is rewritten).
 *
 *  - a person creates a bot (the « Nouveau bot » form, the first bot of an account: sign-up, Google, e-mail link):
 *    NEW_BOT_AUTONOMY, or the choice made in the form (newBotAutonomy);
 *  - a bot creates a bot (`bot_create`, the recruiter's card): never more than its maker, and balanced at most; careful
 *    when the maker's turn has read outside content (childBotAutonomy);
 *  - a bot made from a file or a pasted text (team file, team template, TEAM.md, bot file, Grok import): careful,
 *    whatever the file says — a shared file hands out no trust (IMPORTED_BOT_AUTONOMY). The hosted first-run template
 *    (publicsignup.ts → commitTeamFile) is a team file too, so it stays careful (test "first run: … careful bots").
 *  - copies keep their source's level: a duplicate, a restored bot (trash), a helper or background task (its parent's).
 *  - the store's own fallback, for a path that names no level (a group, an internal bot), is UNNAMED_BOT_AUTONOMY:
 *    it fails safe; every creation path above names its level.
 */
export const NEW_BOT_AUTONOMY: Autonomy = "balanced";
/** Deliberately not the default: what comes from a file (or a hosted first-run template) asks before acting. */
export const IMPORTED_BOT_AUTONOMY: Autonomy = "careful";
/** What bots.create uses when the caller names no level: fails safe. Not the default for a new bot (see above). */
export const UNNAMED_BOT_AUTONOMY: Autonomy = "careful";
const CHOOSABLE: readonly Autonomy[] = ["careful", "balanced", "trusted"];
const RANK: Record<string, number> = { careful: 0, balanced: 1, trusted: 2, auto: 3 };

/** The autonomy a new bot gets: the creator's choice when it is one of the three offered, else the default. */
export function newBotAutonomy(choice: unknown): Autonomy {
  return (CHOOSABLE as readonly unknown[]).includes(choice) ? (choice as Autonomy) : NEW_BOT_AUTONOMY;
}

/**
 * The autonomy of a bot created by another bot: the default, lowered to its maker's level when the maker has less
 * (a careful bot makes careful bots; a trusted one makes balanced ones, never trusted). An unknown level counts as
 * careful, and so does a maker whose turn has read outside content (the page may have dictated the new bot).
 */
export function childBotAutonomy(maker: { autonomy?: string } | null | undefined, o: { tainted?: boolean } = {}): Autonomy {
  if (o.tainted) return "careful";
  const rank = RANK[maker?.autonomy ?? ""] ?? 0;
  return rank < RANK[NEW_BOT_AUTONOMY] ? "careful" : NEW_BOT_AUTONOMY;
}
