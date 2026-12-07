/**
 * The bot's screen viewer says WHY the screen does not show (sweep reports: « messages distincts »), one case each:
 *   - "password": the screen's password was refused (the remote-screen client's `securityfailure`, or a
 *     `credentialsrequired` the app cannot answer — noVNC docs/API.md, events « securityfailure » and
 *     « credentialsrequired »);
 *   - "expired": your session in Sklubot ended (the screen route answers 401) — sign in again, nothing is lost;
 *   - "asleep": the bot's computer sleeps (no screen, a Linux computer) — « Réveiller » wakes it;
 *   - "unreachable": the computer does not answer (any other failure) — it is tried again on its own, and « Réessayer »;
 *   - "offline": the app lost its connection to the Sklubot server itself (the events stream is down, store `online`
 *     false): the computer is not the problem, so it is not called « injoignable » (audit R4).
 * Our own code.
 */
export type ScreenProblem = "password" | "expired" | "asleep" | "unreachable" | "offline";

/** The HTTP answer of GET /api/bots/:id/screen, as the viewer's status: 401 / 403 is the session, not the computer. */
export function screenStatusOf(httpStatus: number): "ok" | "none" | "expired" | "error" {
  if (httpStatus === 204) return "none";
  if (httpStatus >= 200 && httpStatus < 300) return "ok";
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 419) return "expired";
  return "error";
}

/** Which message to show, or null when the screen shows (or is still loading). The password case wins. */
export function screenProblem(p: { status: string; liveAuth?: "refused" | null; linux: boolean; asleep?: boolean; offline?: boolean }): ScreenProblem | null {
  if (p.offline && p.status !== "ok") return "offline";
  if (p.liveAuth === "refused") return "password";
  if (p.status === "expired") return "expired";
  if (p.status === "none") return p.linux || p.asleep ? "asleep" : null;
  if (p.status === "error") return p.asleep ? "asleep" : "unreachable";
  // Audit 41: a sleeping computer is said to sleep (with « Réveiller ») while its screen is still loading, not « Connexion… ».
  if (p.status === "loading" && p.asleep) return "asleep";
  return null;
}
