import { computerKind } from "./computer.js";
import { linuxExec } from "./linux.js";

/**
 * The one door from the video studio to the bot's Linux desktop (voice cleaning, reading a rush, MP4 render).
 * Production always goes through linuxExec. The end-to-end test (server/test/studio-pipeline-e2e.test.ts) swaps in
 * a runner that executes the same Python templates on this machine, so the real pipeline can be checked where no
 * desktop container exists.
 */
type Exec = typeof linuxExec;
let replacement: Exec | null = null;

export const studioExec: Exec = (...args) => (replacement ?? linuxExec)(...args);
/** True when the studio can run its desktop jobs (a Linux desktop per bot, or the test runner). */
export const studioDesktopReady = () => replacement !== null || computerKind() === "linux";

/** Tests only: run the studio's desktop jobs with `exec` (null puts the real desktop back). */
export function setStudioExecForTests(exec: Exec | null) {
  replacement = exec;
}
