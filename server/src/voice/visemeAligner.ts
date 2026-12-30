import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { rhubarbTrack, type VisemeTrack } from "../clientshared/companionVisemes.ts";
import { wavDurationMs } from "./vad.ts";

const run = promisify(execFile);
let working = false;
export type VisemeAligner = (wav: Buffer, signal: AbortSignal) => Promise<VisemeTrack | null>;

/** Opt-in operator-local analysis, no shell, network, transcript, downloads or paid provider.
 * At most one process at a time; missing/slow/invalid analysis never blocks voice beyond the deadline.
 * Configure an independently verified Rhubarb binary ONLY in an isolated preproduction environment.
 */
export function localVisemeAligner(binary: string | undefined): VisemeAligner | undefined {
  if (!binary || !isAbsolute(binary)) return undefined;
  return async (wav, signal) => {
    const ms = wavDurationMs(wav);
    if (working || signal.aborted || ms < 200 || ms > 10_000 || wav.length > 1_048_576) return null;
    working = true;
    let dir: string | undefined;
    try {
      dir = await mkdtemp(join(tmpdir(), "ollobu-viseme-"));
      const audio = join(dir, "speech.wav");
      await writeFile(audio, wav, { mode: 0o600 });
      signal.throwIfAborted();
      const { stdout } = await run(binary, ["-r", "phonetic", "-f", "json", "--threads", "1", "-q", audio],
        { signal, timeout: 1500, maxBuffer: 128 * 1024, windowsHide: true });
      return rhubarbTrack(JSON.parse(stdout), ms);
    } catch { return null; }
    finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      working = false;
    }
  };
}
