import { existsSync } from "node:fs";
import { chmod, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { freeLlmRuntimeAvailable, freeLlmUnavailable, retireFreeLlmRuntimes, withFreeLlmRuntime, type FreeLlmEndpoint } from "./freellmapi-runtime.js";

const socket = () => process.env.FREELLMAPI_SOCKET;
const workerHeader = "x-sklubot-free-worker";
const responseHeaders = ["content-type", "retry-after", "x-request-id"];
type WorkerConfig = { userId: string; version: string; endpoints: FreeLlmEndpoint[] };

export function freeLlmAvailable() {
  const socketPath = socket();
  return socketPath ? existsSync(socketPath) : freeLlmRuntimeAvailable();
}

function send(socketPath: string, path: string, config: WorkerConfig | { userId: string }, body?: string, signal?: AbortSignal | null): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path, method: "POST", signal: signal ?? undefined,
      headers: { [workerHeader]: Buffer.from(JSON.stringify(config)).toString("base64url"), "content-length": Buffer.byteLength(body ?? "") },
    }, (res) => {
      const status = res.statusCode ?? 503;
      const headers = new Headers();
      for (const name of responseHeaders) {
        const value = res.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      resolve(new Response(status === 204 ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
    });
    req.once("error", () => reject(signal?.aborted ? signal.reason : freeLlmUnavailable()));
    req.end(body);
  });
}

type Connection = { origin: string; key: string; fetch?: typeof fetch };
export async function withFreeLlmConnection<T>(config: WorkerConfig, signal: AbortSignal | undefined, run: (local: Connection) => Promise<T>): Promise<T> {
  const socketPath = socket();
  if (!socketPath) return withFreeLlmRuntime(config.userId, config.version, config.endpoints, run);
  const ready = await send(socketPath, "/prepare", config, undefined, signal);
  if (!ready.ok) { await ready.body?.cancel(); throw freeLlmUnavailable(); }
  // The socket grants access to the private bridge. The worker's bearer token stays inside it.
  return run({ origin: "http://freellmapi.local", key: "socket", fetch: (_url, init) =>
    send(socketPath, "/chat", config, typeof init?.body === "string" ? init.body : undefined, init?.signal),
  });
}

export async function retireFreeLlmConnections(userId: string) {
  const socketPath = socket();
  if (!socketPath) { retireFreeLlmRuntimes(userId); return; }
  try { const res = await send(socketPath, "/retire", { userId }, undefined, AbortSignal.timeout(2000)); await res.body?.cancel(); }
  catch { /* A stopped service has no workers; the next request also uses a new credential hash. */ }
}

export function freeLlmBridge() {
  return createServer(async (req, res) => {
    const cancel = new AbortController();
    res.once("close", () => cancel.abort());
    try {
      const header = req.headers[workerHeader];
      if (req.method !== "POST" || typeof header !== "string") { res.writeHead(404).end(); return; }
      const config = JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as WorkerConfig;
      if (req.url === "/retire") { retireFreeLlmRuntimes(config.userId); res.writeHead(204).end(); return; }
      if (req.url !== "/prepare" && req.url !== "/chat") { res.writeHead(404).end(); return; }
      await withFreeLlmRuntime(config.userId, config.version, config.endpoints, async (local) => {
        if (req.url === "/prepare") { res.writeHead(204).end(); return; }
        const upstream = await fetch(`${local.origin}/v1/chat/completions`, {
          method: "POST", headers: { authorization: `Bearer ${local.key}`, "content-type": "application/json" },
          body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: "half", redirect: "error", signal: cancel.signal,
        } as RequestInit & { duplex: "half" });
        for (const header of responseHeaders) {
          const value = upstream.headers.get(header);
          if (value) res.setHeader(header, value);
        }
        res.writeHead(upstream.status);
        if (upstream.body) await pipeline(upstream.body as unknown as NodeReadableStream<Uint8Array>, res, { signal: cancel.signal });
        else res.end();
      });
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: freeLlmUnavailable().message } }));
    }
  });
}

export async function listenFreeLlmBridge(socketPath: string) {
  // The volume contains only this socket. Mode 0600 also keeps account workers out of the bridge.
  await rm(socketPath, { force: true });
  const previous = process.umask(0o177);
  const server = freeLlmBridge();
  try {
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(socketPath, resolve); });
    await chmod(socketPath, 0o600);
    return server;
  } finally { process.umask(previous); }
}
