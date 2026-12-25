import { ApiError } from "../api";

const FIRST_WAIT_MS = 2_000, LONGEST_WAIT_MS = 30_000;

/**
 * Asks again until the server gives a usable answer: a lost network, a missed deadline, a 5xx or another page in the
 * server's place says nothing about the account. `onLost` runs each time. A refusal of the server (4xx) is an answer: it
 * is thrown. Each wait is twice the last one, 30 s at most, cut short when the browser is back online.
 */
export async function untilAnswered<T extends object>(ask: () => Promise<T>, onLost: () => void): Promise<T> {
  for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * 2, LONGEST_WAIT_MS)) {
    try {
      const answer = await ask();
      if (answer && typeof answer === "object") return answer;
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0 && e.status < 500) throw e;
    }
    onLost();
    await new Promise<void>((done) => {
      const end = () => { clearTimeout(timer); window.removeEventListener("online", end); done(); };
      const timer = setTimeout(end, wait);
      window.addEventListener("online", end);
    });
  }
}
