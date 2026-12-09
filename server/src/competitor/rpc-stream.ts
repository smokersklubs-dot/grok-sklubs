import { JsonLineDecoder, type RpcMessage } from "./vendor/openbot/jsonl.js";

/** Only accept JSON-RPC 2.0 objects. Transport is fail-closed; provider errors never echo raw frames. */
export function isRpcFrame(value: unknown): value is RpcMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const x = value as Record<string, unknown>;
  if (x.jsonrpc !== "2.0") return false;
  const idOk = typeof x.id === "string" || (typeof x.id === "number" && Number.isFinite(x.id)) || x.id === null;
  if (typeof x.method === "string") return x.method.length > 0 && !("result" in x) && !("error" in x) && (!("id" in x) || idOk);
  return idOk && ("result" in x) !== ("error" in x);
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
