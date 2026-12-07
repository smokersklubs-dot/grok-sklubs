import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chown, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ProviderError } from "./llm/types.js";

export type FreeLlmEndpoint = {
  baseUrl: string; apiKey?: string; label: string;
  models: Array<{ model: string; displayName: string; supportsTools: boolean; supportsVision: boolean }>;
};
type Runtime = { origin: string; key: string };
type Worker = {
  uid: number; runtime: Promise<Runtime>; child?: ChildProcess;
  users: number; idle?: NodeJS.Timeout; obsolete?: boolean;
};

const home = () => process.env.FREELLMAPI_HOME ?? "/opt/freellmapi";
export const freeLlmRuntimeAvailable = () => existsSync(join(home(), "node")) && existsSync(join(home(), "server", "dist", "index.js"));
const workers = new Map<string, Worker>();
const slots = new Set<number>();
const MAX_WORKERS = 6;
const IDLE_MS = 60_000;
const ADMIN_EMAIL = "runtime@sklubot.internal";
// A first start on a small shared VPS (database migrations, cold disk) can take well over 15 s.
const STARTUP_MS = 60_000;
export const freeLlmUnavailable = () => new ProviderError("FreeLLMAPI is unavailable. Try again shortly.", { status: 503, transient: true });

async function localPort(): Promise<number> {
  const listener = createServer();
  const port = await new Promise<number>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = listener.address();
      if (address && typeof address !== "string") resolve(address.port);
      else reject(freeLlmUnavailable());
    });
  });
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  return port;
}

async function readJson(origin: string, path: string, init?: RequestInit): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(origin + path, { ...init, redirect: "error", signal: AbortSignal.timeout(1200) });
    if (!res.ok) { await res.body?.cancel(); return null; }
    return await res.json() as Record<string, unknown>;
  } catch { return null; }
}

async function start(worker: Worker, endpoints: FreeLlmEndpoint[], finished: () => void): Promise<Runtime> {
  let path: string | undefined;
  let ownedByWorker = false;
  const separateUser = process.platform === "linux" && process.getuid?.() === 0;
  const cleanup = () => {
    if (!path) { finished(); return; }
    if (ownedByWorker) {
      // The service has no DAC_OVERRIDE; clean up as the owner of the private worker directory.
      execFile("/bin/rm", ["-rf", "--", path], { uid: worker.uid, gid: worker.uid, env: {} }, (error) => {
        if (error) console.warn("[freellmapi] worker cleanup failed:", error.code);
        finished();
      });
    } else void rm(path, { recursive: true, force: true }).catch(() => {}).finally(finished);
  };
  const password = randomBytes(32).toString("base64url");
  try {
    path = await mkdtemp(join(tmpdir(), "sklubot-freellmapi-"));
    if (separateUser) { await chown(path, worker.uid, worker.uid); ownedByWorker = true; }
    const port = await localPort();
    const origin = `http://127.0.0.1:${port}`;
    const cwd = home();
    const child = spawn(join(cwd, "node"), ["--max-old-space-size=160", "server/dist/index.js"], {
      cwd, stdio: ["ignore", "ignore", "pipe"], ...(separateUser ? { uid: worker.uid, gid: worker.uid } : {}),
      env: {
        PATH: "/usr/bin:/bin", NODE_ENV: "production", HOME: path, TMPDIR: path,
        HOST: "127.0.0.1", PORT: String(port), FREEAPI_DB_PATH: join(path, "freeapi.db"),
        ENCRYPTION_KEY: randomBytes(32).toString("hex"),
        FREEAPI_CONFIG_JSON: JSON.stringify({ admin: { email: ADMIN_EMAIL, password }, customProviders: endpoints }),
      },
    });
    worker.child = child;
    // Keep the end of its error output: a failed start then says why in the service log.
    let stderr = "";
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-1500); });
    let exited = false;
    let exitReason = "startup deadline";
    child.once("close", (code, signal) => { exited = true; exitReason = `exit ${code ?? signal}`; cleanup(); });
    child.once("error", (error: NodeJS.ErrnoException) => { exited = true; exitReason = error.code ?? "spawn failed"; });
    const deadline = Date.now() + STARTUP_MS;
    while (!exited && Date.now() < deadline) {
      const session = await readJson(origin, "/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ADMIN_EMAIL, password }),
      });
      if (typeof session?.token === "string") {
        const api = await readJson(origin, "/api/settings/api-key", { headers: { authorization: `Bearer ${session.token}` } });
        if (typeof api?.apiKey === "string" && api.apiKey) return { origin, key: api.apiKey };
      }
      await delay(180);
    }
    throw new Error(stderr.trim() ? `${exitReason}: ${stderr.trim().split("\n").slice(-5).join(" | ")}` : exitReason);
  } catch (error) {
    const cause = error as NodeJS.ErrnoException;
    console.warn("[freellmapi] worker startup failed:", cause.code ?? cause.message);
    if (worker.child) worker.child.kill("SIGKILL");
    else cleanup();
    throw freeLlmUnavailable();
  }
}

export function retireFreeLlmRuntimes(userId: string) {
  for (const [id, worker] of workers) {
    if (!id.startsWith(`${userId}:`)) continue;
    worker.obsolete = true;
    if (worker.users === 0) worker.child?.kill("SIGKILL");
  }
}

function acquire(userId: string, version: string, endpoints: FreeLlmEndpoint[]): Worker {
  const id = `${userId}:${version}`;
  let worker = workers.get(id);
  if (!worker || worker.obsolete) {
    if (!freeLlmRuntimeAvailable()) throw freeLlmUnavailable();
    let index = 0;
    while (slots.has(index) && index < MAX_WORKERS) index++;
    if (index >= MAX_WORKERS) {
      const idle = [...workers.values()].find((item) => item.users === 0 && !item.obsolete);
      if (idle) { idle.obsolete = true; idle.child?.kill("SIGKILL"); }
      throw new ProviderError("FreeLLMAPI is busy. Try again in a few seconds.", { status: 503, transient: true });
    }
    slots.add(index);
    const created: Worker = { uid: 22000 + index, users: 0, runtime: undefined! };
    created.runtime = start(created, endpoints, () => {
      if (workers.get(id) === created) workers.delete(id);
      slots.delete(index);
      clearTimeout(created.idle);
    });
    workers.set(id, created);
    worker = created;
  }
  clearTimeout(worker.idle);
  worker.users++;
  return worker;
}

export async function withFreeLlmRuntime<T>(userId: string, version: string, endpoints: FreeLlmEndpoint[], run: (runtime: Runtime) => Promise<T>): Promise<T> {
  const worker = acquire(userId, version, endpoints);
  try { return await run(await worker.runtime); }
  finally {
    if (--worker.users === 0) {
      if (worker.obsolete) worker.child?.kill("SIGKILL");
      else worker.idle = setTimeout(() => { worker.obsolete = true; worker.child?.kill("SIGKILL"); }, IDLE_MS).unref();
    }
  }
}
