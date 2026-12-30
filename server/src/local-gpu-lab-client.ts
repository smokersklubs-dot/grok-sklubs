import { setTimeout as delay } from "node:timers/promises";
import { ProviderError, type TurnRequest, type TurnResult } from "./llm/types.js";
import { OpenAiCompatProvider } from "./llm/openai-compat.js";
import { normalizeLabJson } from "./local-gpu-json.js";
import { firstBytes, PAGE_BYTES } from "./textdecode.js";
import { localGpuConfig, gpuListsModel, localGpuTurnAllowed, LOCAL_GPU_ID } from "./local-gpu-policy.js";

type Environment = Record<string, string | undefined>;
const refused = () => new ProviderError("Local GPU is not configured, available or authorized. No remote fallback was used.", { status: 503, transient: false });

// Fixed local destination + no redirects. Never send the key to another address.
function localFetch(base: string, url: string, init: RequestInit) {
  if (url !== base + "/models" && url !== base + "/chat/completions") throw refused();
  return fetch(url, { ...init, redirect: "error" });
}
export class GpuDiscoveryError extends ProviderError {
  constructor(readonly reason: "worker_offline"|"worker_not_ready"|"worker_access_denied"|"worker_model_missing"|"worker_invalid_response"|"worker_timeout"|"worker_unreachable") {
    super(reason, {status:503, transient:false});
  }
}

// Retry discovery only. A generation may have consumed quota even if its response was lost.
async function discover(c: NonNullable<ReturnType<typeof localGpuConfig>>, parent?: AbortSignal) {
  const signal = AbortSignal.any([AbortSignal.timeout(3000), ...(parent ? [parent] : [])]);
  try {
    for (let attempt=0; ; attempt++) {
      if (attempt) await delay(attempt*200, undefined, {signal});
      let r: Response;
      try {
        r = await localFetch(c.base, c.base + "/models", {
          headers: {authorization:"Bearer "+c.token}, signal,
        });
      } catch (error) {
        const cause = error instanceof Error ? error.cause : null;
        if (cause && typeof cause === "object" && "code" in cause && cause.code === "ECONNREFUSED") {
          if (attempt < 2) continue;
          throw new GpuDiscoveryError("worker_offline");
        }
        throw new GpuDiscoveryError("worker_unreachable");
      }
      if (!r.ok) {
        await r.body?.cancel().catch(()=>{});
        if (r.status===503 && attempt<2 && !r.headers.has("retry-after")) continue;
        if (r.status===401 || r.status===403) throw new GpuDiscoveryError("worker_access_denied");
        throw new GpuDiscoveryError(r.status===503 ? "worker_not_ready" : "worker_invalid_response");
      }
      const bytes=await firstBytes(r,PAGE_BYTES+1);
      if (bytes.length>PAGE_BYTES) throw new GpuDiscoveryError("worker_invalid_response");
      const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
      if (!Array.isArray(body?.data)) throw new GpuDiscoveryError("worker_invalid_response");
      if (!gpuListsModel(body,c.model)) throw new GpuDiscoveryError("worker_model_missing");
      return;
    }
  } catch (error) {
    if (parent?.aborted) throw refused();
    if (signal.aborted) throw new GpuDiscoveryError("worker_timeout");
    if (error instanceof GpuDiscoveryError) throw error;
    throw new GpuDiscoveryError("worker_invalid_response");
  }
}

// Only the explicitly mounted qualification route can call this: no agent, tools,
// side models, memory, or ordinary conversation routing.
export async function localGpuLabRequest(env: Environment, owner: string | null, req: TurnRequest, jsonObject = false): Promise<TurnResult> {
  const c = localGpuConfig(env);
  if (env.OLLOBU_GPU_QUALIFICATION_ENABLED !== "1" || !c || req.model !== c.model || !localGpuTurnAllowed(req, owner)) throw refused();
  await discover(c, req.signal);
  if (req.probe) return { model: c.model, content: [], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 } };
  const delegate = new OpenAiCompatProvider({
    id: LOCAL_GPU_ID, label: "Ollobu GPU", baseUrl: c.base, apiKeyEnv: "OLLOBU_GPU_TOKEN",
    apiKey: () => c.token, models: [c.model], images: false, sendsEffort: false,
    maxOutputTokens: 512, fetch: (url, init) => localFetch(c.base, url, init),
    extraBody: () => ({ ...(c.model === "muse-glimmer-30b" ? { chat_template_kwargs: { reasoning_effort: "low" } } : {}), ...(jsonObject ? { response_format: { type: "json_object" } } : {}) }),
  });
  const answer = await delegate.runTurn({ ...req, model: c.model, singleAttempt: true, maxTokens: Math.min(req.maxTokens ?? 512, 512), onText: jsonObject ? undefined : req.onText, onToolStart: undefined, onToolInput: undefined });
  if (answer.stopReason === "tool_use" || answer.content.some(block => block.type === "tool_use" || block.type === "tool_result")) throw refused();
  if (jsonObject) {
    if (answer.stopReason !== "end" || answer.content.some(block => block.type !== "text")) throw refused();
    const text = normalizeLabJson(answer.content.map(block => block.type === "text" ? block.text : "").join(""));
    if (text === null) throw new ProviderError("Invalid complete JSON object; no remote fallback was used.", { status: 422, transient: false });
    req.onText?.(text);
    return { ...answer, content: [{ type: "text", text }], usage: { ...answer.usage, costUsd: 0 } };
  }
  return { ...answer, usage: { ...answer.usage, costUsd: 0 } };
}
