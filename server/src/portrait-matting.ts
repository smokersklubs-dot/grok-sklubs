import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

const MODEL_BYTES = 6_632_188;
const MODEL_HASH = "92e49898c3e05a6d7a944fc67a8cb87c4aad754ffb6ebd949528c7d1105fee3a";
const MAX_INPUT_BYTES = 4_490_000;
const MAX_OUTPUT_BYTES = 4_490_000;
export const PORTRAIT_MODEL = "modnet-portrait-v1";
export class PortraitError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 413 | 429 | 500 | 503, readonly code: string) { super(code); }
}
export type PortraitRunner = {
  configured(): Promise<boolean>;
  cutout(account: string, input: Buffer, maxBytes: number, signal?: AbortSignal): Promise<Buffer>;
};

type Settings = { python: string; script: string; model: string };
function settings(env: NodeJS.ProcessEnv): Settings | null {
  if (env.OLLOBU_LOCAL_PORTRAIT_MATTING !== "1" || process.platform !== "linux") return null;
  const python = env.OLLOBU_PORTRAIT_PYTHON ?? "", script = env.OLLOBU_PORTRAIT_SCRIPT ?? "", model = env.OLLOBU_PORTRAIT_MODEL ?? "";
  return [python, script, model].every(isAbsolute) ? { python, script, model } : null;
}
async function available(cfg: Settings | null): Promise<boolean> {
  if (!cfg) return false;
  try {
    await access(cfg.python);
    const [script, model] = await Promise.all([stat(cfg.script), stat(cfg.model)]);
    return script.isFile() && model.isFile() && model.size === MODEL_BYTES &&
      createHash("sha256").update(await readFile(cfg.model)).digest("hex") === MODEL_HASH;
  } catch { return false; }
}

/** One worker globally per Node process, shared by portrait and object modes. No unbounded queue. */
let active = false;
type WorkerConfig = { python: string; script: string; args: string[]; workerEnv: Record<string,string>;
  timeoutMs: number; mode: "portrait" | "object" };
export async function runLocalCutout(cfg: WorkerConfig, account: string, input: Buffer, maxBytes: number,
  signal?: AbortSignal): Promise<Buffer> {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_OUTPUT_BYTES || input.length < 1 || input.length > MAX_INPUT_BYTES)
        throw new PortraitError(413, "portrait.too_large");
      if (signal?.aborted) throw new PortraitError(409, "portrait.cancelled");
      if (active) throw new PortraitError(429, "portrait.busy");
      active = true;
      let scratch: string | undefined;
      try {
        const scope = createHash("sha256").update(account).digest("hex").slice(0, 16);
        scratch = await mkdtemp(join(tmpdir(), "ollobu-" + cfg.mode + "-" + scope + "-"));
        const source = join(scratch, "source.bin"), output = join(scratch, "cutout.png");
        await writeFile(source, input, { mode: 0o600, flag: "wx" });
        await new Promise<void>((resolve, reject) => {
          const child = spawn(cfg.python, ["-I", cfg.script, ...cfg.args, "--source", source,
            "--output", output, "--max-png-bytes", String(maxBytes)], {
            cwd: scratch, stdio: "ignore",
            env: { PATH: "/usr/bin:/bin", HOME: scratch, LANG: "C.UTF-8", OPENBLAS_NUM_THREADS: "1",
              OMP_NUM_THREADS: "1", ...cfg.workerEnv }
          });
          let failed = false, timedOut = false;
          const abort = () => { child.kill("SIGKILL"); };
          const timer = setTimeout(() => { timedOut = true; abort(); }, cfg.timeoutMs);
          child.once("error", () => { failed = true; });
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) abort();
          // Wait for close, including after abort/timeout, before removing files and freeing capacity.
          child.once("close", (code) => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
            if (signal?.aborted) return reject(new PortraitError(409, "portrait.cancelled"));
            if (failed || timedOut) return reject(new PortraitError(500, "portrait.failed"));
            if (code === 0) return resolve();
            if (code === 3) return reject(new PortraitError(413, "portrait.too_large"));
            if (code === 4) return reject(new PortraitError(503, "portrait.unavailable"));
            return reject(new PortraitError(500, "portrait.failed"));
          });
        });
        if (signal?.aborted) throw new PortraitError(409, "portrait.cancelled");
        const info = await stat(output);
        if (!info.isFile() || info.size > maxBytes || info.size < 33) throw new PortraitError(413, "portrait.too_large");
        const png = await readFile(output);
        // Reject non-PNG and non-RGBA output. The pinned worker also verifies and preserves oriented dimensions.
        const magic = Buffer.from([137,80,78,71,13,10,26,10]);
        if (!png.subarray(0,8).equals(magic) || png.toString("ascii",12,16) !== "IHDR" || png[25] !== 6)
          throw new PortraitError(500, "portrait.failed");
        const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
        if (!width || !height || width * height > 16_000_000) throw new PortraitError(500, "portrait.failed");
        return png;
      } catch (error) {
        if (error instanceof PortraitError) throw error;
        throw new PortraitError(500, "portrait.failed");
      } finally {
        try { if (scratch) await rm(scratch, { recursive: true, force: true }); } finally { active = false; }
      }
}

export function createPortraitRunner(env: NodeJS.ProcessEnv = process.env): PortraitRunner {
  return {
    configured: () => available(settings(env)),
    async cutout(account, input, maxBytes, signal) {
      const cfg = settings(env);
      if (!(await available(cfg)) || !cfg) throw new PortraitError(503, "portrait.unavailable");
      return runLocalCutout({...cfg,args:["--model",cfg.model],workerEnv:{OLLOBU_LOCAL_PORTRAIT_MATTING:"1",
        OLLOBU_PORTRAIT_RESOURCE_LIMITS:"1"},timeoutMs:20_000,mode:"portrait"},account,input,maxBytes,signal);
    }
  };
}

export const localPortraitRunner = createPortraitRunner();
