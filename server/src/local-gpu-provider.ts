import { ownerAccountId } from "./hosted.js";
import { appendProvider, ProviderError, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { OpenAiCompatProvider } from "./llm/openai-compat.js";
import { normalizeLabJson } from "./local-gpu-json.js";
import { firstJson } from "./textdecode.js";
import { localGpuConfig, gpuListsModel, localGpuTurnAllowed, LOCAL_GPU_ID } from "./local-gpu-policy.js";

const config = () => localGpuConfig(process.env);
const refused = () => new ProviderError("Local GPU is not configured, available or authorized. No remote fallback was used.", { status: 503, transient: false });
const owns = (userId?: string | null) => !!userId && ownerAccountId() === userId;
// Fixed local destination + no redirects. Never send the key to another address.
function localFetch(base: string, url: string, init: RequestInit) {
  if (url !== base + "/models" && url !== base + "/chat/completions") throw refused();
  return fetch(url, { ...init, redirect: "error" });
}
async function live(c: NonNullable<ReturnType<typeof config>>, signal?: AbortSignal) {
  try {
    const r = await localFetch(c.base, c.base + "/models", {
      headers: { authorization: "Bearer " + c.token },
      signal: AbortSignal.any([AbortSignal.timeout(3000), ...(signal ? [signal] : [])]),
    });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return false; }
    return gpuListsModel(await firstJson(r), c.model);
  } catch { return false; }
}

// Only the explicitly mounted qualification route can call this: no agent, tools,
 // side models, memory, or ordinary conversation routing.
export async function runLocalGpuLabTurn(req: TurnRequest, jsonObject = false): Promise<TurnResult> {
    const c = config();
    if (process.env.OLLOBU_GPU_QUALIFICATION_ENABLED !== "1" || !c || req.model !== c.model || !localGpuTurnAllowed(req, ownerAccountId()) || !await live(c, req.signal)) throw refused();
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
export const localGpuProvider: LlmProvider = {
  id: LOCAL_GPU_ID, label: "Ollobu GPU (private lab)",
  models: [], available: () => false, allowedFor: owns,
  async runTurn() { throw refused(); },
};
appendProvider(localGpuProvider);

// Do not advertise these models in ordinary bots before the auxiliary paths are qualified.
export async function localGpuChoices(_userId: string): Promise<Array<{ ref: string; provider: string; model: string; kind: "api"; free: boolean; unavailable?: true; note?: string }>> {
  return [];
}
