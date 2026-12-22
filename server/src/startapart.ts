import { noteSignal } from "./sentinel/signals.js";

/**
 * Starts one part of the server on its own: when it cannot (an unreadable line in the database), the operator is told
 * (the Sentinelle reads this signal), the server's log says which one, and the other parts start all the same.
 */
export function startApart(start: () => unknown): void {
  const failed = (err: unknown) => { noteSignal("uncaught", "start"); console.error(`[start] ${start.name || "a part of the server"} did not start:`, err); };
  try { void Promise.resolve(start()).catch(failed); } catch (err) { failed(err); }
}
