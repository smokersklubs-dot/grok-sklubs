import { Worker } from "node:worker_threads";
import { OfficeError } from "./officepreview.js";

/**
 * The Office preview (officepreview.ts) beside the server, in a worker thread like the database copy of a backup
 * (backuparchive.ts): however long a document takes to read, the server goes on answering. Stopped at a time limit, at a
 * memory limit, and when the person who asked for it leaves; two at once at most for the whole server, the next ones wait.
 */
export const OFFICE_WORK = { timeoutMs: 15_000, heapMb: 512, atOnce: 2 };

let running = 0;
const waiting: (() => void)[] = [];
async function place(): Promise<() => void> {
  if (running >= OFFICE_WORK.atOnce) await new Promise<void>((go) => waiting.push(go)); // the one that ends hands its place over
  else running++;
  return () => { const next = waiting.shift(); if (next) next(); else running--; };
}

const CODE = `
const { parentPort, workerData } = require("node:worker_threads");
import(workerData.reader).then(({ officePreview, OfficeError }) => {
  try { parentPort.postMessage({ json: JSON.stringify(officePreview(Buffer.from(workerData.file.buffer), workerData.ext)) }); }
  catch (err) { parentPort.postMessage(err instanceof OfficeError ? { refused: err.message } : { failed: String((err && err.stack) || err) }); }
}, (err) => parentPort.postMessage({ failed: String((err && err.stack) || err) }));`;

/** The preview as the JSON text to send (put together in the worker too). Refusals are OfficeError, as from officePreview. */
export async function officePreviewJson(file: Buffer, ext: string, signal?: AbortSignal): Promise<string> {
  const leave = await place();
  try {
    signal?.throwIfAborted();
    const reader = new URL(import.meta.url.replace(/officeworker(\.[jt]s)([?#].*)?$/, "officepreview$1")).href;
    const copy = new Uint8Array(file);
    const w = new Worker(CODE, { eval: true, workerData: { reader, ext, file: copy }, transferList: [copy.buffer], resourceLimits: { maxOldGenerationSizeMb: OFFICE_WORK.heapMb } });
    let timer: NodeJS.Timeout | undefined, gone: (() => void) | undefined;
    try {
      return await new Promise<string>((resolve, reject) => {
        const tooLarge = () => reject(new OfficeError("This file is too large to preview."));
        timer = setTimeout(tooLarge, OFFICE_WORK.timeoutMs);
        gone = () => reject(signal!.reason ?? new Error("Stopped."));
        signal?.addEventListener("abort", gone, { once: true });
        w.once("message", (m: { json?: string; refused?: string; failed?: string }) => {
          if (m.json !== undefined) resolve(m.json);
          else reject(m.refused ? new OfficeError(m.refused) : new Error(`The Office preview failed: ${m.failed}`));
        });
        w.once("error", (err: NodeJS.ErrnoException) => (err.code === "ERR_WORKER_OUT_OF_MEMORY" ? tooLarge() : reject(err)));
        w.once("exit", () => reject(new Error("The Office preview stopped before its end.")));
      });
    } finally {
      clearTimeout(timer);
      if (gone) signal?.removeEventListener("abort", gone);
      await w.terminate();
    }
  } finally { leave(); }
}
