/**
 * « Sklubot au travail »: the script of the landing page's scroll-driven demo (LandingWork.tsx, WorkDemo.tsx). The
 * section's scroll progress `p` (0 at its top, 1 when its end leaves the screen) is the only clock: the same `p` always
 * gives the same picture, so scrolling back plays the scenario backwards. Pure (no DOM), tested in
 * web/scripts/work-demo.test.mjs.
 */

/** The scenario's beats, in order, with the progress at which each starts. */
export const BEATS = [
  ["start", 0],
  ["typing", 0.14], // the owner types to the team lead
  ["sent", 0.205], // the message is in the chat
  ["leadTyping", 0.235], // the lead writes…
  ["plan", 0.275], // …its short plan
  ["meta", 0.31], // « Plan en 3 étapes · 1 souvenir enregistré »
  ["task", 0.345], // the task card, 0/4
  ["task1", 0.385], // 1/4: the plan is done
  ["hand1", 0.415], // passed to the researcher
  ["hand2", 0.445], // passed to the sales bot
  ["wait", 0.48], // « En attente de 2 bots », first live step
  ["step2", 0.545],
  ["step3", 0.61],
  ["back1", 0.665], // the researcher is done (2/4)
  ["back2", 0.7], // the sales bot is done (3/4)
  ["result", 0.735], // the lead sums up
  ["approve", 0.775], // the approval card for the owner
  ["decided", 0.83], // the owner approves: 4/4
  ["fold", 0.875], // the window folds down to the message bar
] as const;

export type BeatName = (typeof BEATS)[number][0];
/** Index of each beat by name, to compare (`beat >= B.plan`). */
export const B = Object.fromEntries(BEATS.map(([n], i) => [n, i])) as Record<BeatName, number>;
export const LAST_BEAT = BEATS.length - 1;
/** The beat a still picture shows (reduced motion): the work is done and the decision waits for the owner. */
export const FINAL_BEAT = B.approve;

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
/** 0 → 1 between a and b. */
export const span = (p: number, a: number, b: number): number => clamp01((p - a) / (b - a));
const easeOut = (x: number): number => 1 - (1 - x) ** 3;
const easeInOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** The beat shown at progress p. */
export function beatAt(p: number): number {
  let i = 0;
  for (let k = 0; k < BEATS.length; k++) if (p >= BEATS[k][1]) i = k;
  return i;
}

/** The section's scroll progress from its box: top relative to the screen, its height and the screen's height. */
export function progressOf(top: number, height: number, viewport: number): number {
  const run = height - viewport;
  return run > 0 ? clamp01((0 - top) / run) : 0;
}

/** The continuous parts: the window rising (0 → 1), folding (0 → 1), the bar fading out (0 → 1), the title leaving. */
export function motionAt(p: number): { rise: number; fold: number; fade: number; intro: number } {
  return {
    rise: easeOut(span(p, 0.035, 0.13)),
    fold: easeInOut(span(p, BEATS[B.fold][1], 0.945)),
    fade: span(p, 0.95, 0.995),
    intro: 1 - span(p, 0.02, 0.075),
  };
}

/** How many characters of the owner's message are typed in the message bar at p (all of them once sent). */
export function typedAt(p: number, length: number): number {
  if (p >= BEATS[B.sent][1]) return 0;
  return Math.round(span(p, BEATS[B.typing][1], BEATS[B.sent][1] - 0.012) * length);
}

/** A small timer « m:ss » running from 0 at progress a to `seconds` at b. */
export function timerAt(p: number, a: number, b: number, seconds: number): string {
  const s = Math.round(span(p, a, b) * seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The task card's counter at a beat: 0/4, 1/4 once planned, 2/4 and 3/4 as the two bots finish, 4/4 once approved. */
export function doneAt(beat: number): number {
  return beat >= B.decided ? 4 : beat >= B.back2 ? 3 : beat >= B.back1 ? 2 : beat >= B.task1 ? 1 : 0;
}

/** Which live step (0–2) a working bot shows at a beat; 3 once it is done. `late` = the second bot, a little behind. */
export function stepAt(beat: number, late = false): number {
  if (beat >= (late ? B.back2 : B.back1)) return 3;
  if (beat >= B.step3) return 2;
  if (beat >= B.step2) return 1;
  return 0;
}

/** The tab the right-hand panel shows at a beat (it follows what is happening, as the app's own panel would): back to
 * Activité once the owner has decided, where « Mon ordinateur » now shows the owner's own computer, linked. */
export function panelTabAt(beat: number): "activity" | "tasks" | "library" {
  if (beat >= B.decided) return "activity";
  if (beat >= B.approve) return "tasks";
  if (beat >= B.back1) return "library";
  if (beat >= B.hand1) return "activity";
  if (beat >= B.task) return "tasks";
  return "activity";
}

/** « Mon ordinateur » (the owner's own computer, Sklubot Relais): « Relier un ordinateur » at first, linked at the end. */
export const computerLinkedAt = (beat: number): boolean => beat >= B.decided;

/** Whose details the panel shows: the researcher while it browses the web, else the team lead. */
export const panelOnResearcher = (beat: number): boolean => beat >= B.wait && beat < B.back1;

/** The two timers (research, sales): from the hand-off to the bot's return. */
export const TIMERS = {
  research: { a: BEATS[B.hand1][1], b: BEATS[B.back1][1], seconds: 94 },
  sales: { a: BEATS[B.hand2][1], b: BEATS[B.back2][1], seconds: 118 },
} as const;
