import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { config } from "./config.js";

// Operator-only pairing. Never send a project, identity, file name or URL to the composer.
function pairing() {
  try {
    const { owner, digest } = JSON.parse(readFileSync(join(config.dataDir, "score-worker.json"), "utf8"));
    if (typeof owner === "string" && owner && typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest))
      return { owner, digest };
  } catch { /* Optional, disabled by default. */ }
}

type Job = {
  id: string; prompt: string; seconds: number; digest: string; owner: string;
  claimed: boolean; parts: Buffer[]; size: number; finish: (wav?: Buffer) => void;
};
let current: Job | undefined;
let seen = 0, lastKey = "";
export function pairedScore(owner: string, prompt: string, seconds: number, signal: AbortSignal) {
  const pair = pairing();
  if (!pair || pair.owner !== owner) return;
  return new Promise<Buffer>((resolve, reject) => {
    if (signal.aborted || current || lastKey !== pair.digest || Date.now() - seen > 45000)
      return reject(Error("Private composer offline or busy"));
    const id = randomUUID();
    const abort = () => finish();
    function finish(wav?: Buffer) {
      if (current?.id !== id) return;
      current = undefined;
      signal.removeEventListener("abort", abort);
      if (wav) resolve(wav); else reject(Error("Composition stopped"));
    }
    current = { ...pair, id, prompt, seconds, claimed: false, size: 0, parts: [], finish };
    signal.addEventListener("abort", abort, { once: true });
  });
}

export const scoreWorker = new Hono();
scoreWorker.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const pair = pairing();
  const token = /^Bearer ([a-f0-9]{64})$/.exec(c.req.header("authorization") ?? "")?.[1];
  if (!token || !pair || !timingSafeEqual(createHash("sha256").update(token).digest(), Buffer.from(pair.digest, "hex")))
    return c.body(null, 404);
  if (current && (pair.digest !== current.digest || pair.owner !== current.owner)) current.finish();
  seen = Date.now();
  lastKey = pair.digest;
  return next();
});
scoreWorker.post("/poll", (c) => {
  if (!current || current.claimed) return c.body(null, 204);
  current.claimed = true;
  const { id, prompt, seconds } = current;
  return c.json({ id, prompt, seconds });
});
// Ordered sub-MiB parts stay inside the standard API body limit.
scoreWorker.post("/result/:id/:index", async (c) => {
  const job = current;
  const index = c.req.param("index");
  if (!job?.claimed || job.id !== c.req.param("id") || index !== String(job.parts.length))
    return c.body(null, 409);
  const bytes = Buffer.from(await c.req.arrayBuffer());
  if (current !== job || index !== String(job.parts.length)) return c.body(null, 409);
  const end = c.req.header("x-score-end");
  if (end === "failed") job.finish();
  else {
    if (!bytes.length || bytes.length > 960000 || job.parts.length >= 70 ||
        job.size + bytes.length > Math.max(12, job.seconds + 3) * 192000 + 65536) {
      job.finish();
      return c.body(null, 413);
    }
    job.parts.push(bytes);
    job.size += bytes.length;
    if (end === "1") job.finish(Buffer.concat(job.parts));
  }
  return c.body(null, 204);
});
