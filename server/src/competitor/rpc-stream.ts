import { JsonLineDecoder, type RpcMessage } from "./vendor/openbot/jsonl.js";

/** Only accept JSON-RPC 2.0 objects. Transport is fail-closed; provider errors never echo raw frames. */
export function isRpcFrame(value: unknown): value is RpcMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const x = value as Record<string, unknown>;
  if (x.jsonrpc !== "2.0") return false;
  const idOk = typeof x.id === "string" || (typeof x.id === "number" && Number.isFinite(x.id)) || x.id === null;
  if ("method" in x) {
    const paramsOk = !("params" in x) || (x.params !== null && typeof x.params === "object");
    return typeof x.method === "string" && x.method.length > 0 && paramsOk &&
      !("result" in x) && !("error" in x) && (!("id" in x) || idOk);
  }
  if (!("id" in x) || !idOk || "params" in x || ("result" in x) === ("error" in x)) return false;
  if ("error" in x) {
    if (!x.error || typeof x.error !== "object" || Array.isArray(x.error)) return false;
    const error = x.error as Record<string, unknown>;
    return typeof error.code === "number" && Number.isInteger(error.code) && typeof error.message === "string";
  }
  return true;
}
export function rpcStream() {
  const decoder = new JsonLineDecoder(isRpcFrame);
  let closed = false;
  return {
    push(bytes: Uint8Array) {
      if (closed) throw new Error("RPC stream closed");
      try { return decoder.push(bytes); } catch { closed = true; throw new Error("Invalid provider RPC stream"); }
    },
    end() {
      if (closed) return [];
      closed = true;
      try { return decoder.end(); } catch { throw new Error("Invalid provider RPC stream"); }
    },
  };
}
