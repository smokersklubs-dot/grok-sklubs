import { ownerAccountId } from "./hosted.js";
import { appendProvider, ProviderError, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { OpenAiCompatProvider } from "./llm/openai-compat.js";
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

export const localGpuProvider: LlmProvider = {
  id: LOCAL_GPU_ID, label: "Ollobu GPU (private lab)",
  get models() { const c = config(); return c ? [c.model] : []; },
  available: () => !!config(),
  allowedFor: owns,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const c = config();
    if (!c || req.model !== c.model || !localGpuTurnAllowed(req, ownerAccountId()) || !await live(c, req.signal)) throw refused();
    if (req.probe) return { model: c.model, content: [], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 } };
    const delegate = new OpenAiCompatProvider({
      id: LOCAL_GPU_ID, label: "Ollobu GPU", baseUrl: c.base, apiKeyEnv: "OLLOBU_GPU_TOKEN",
      apiKey: () => c.token, models: [c.model], images: false, sendsEffort: false,
      maxOutputTokens: 512, fetch: (url, init) => localFetch(c.base, url, init),
      extraBody: () => c.model === "muse-glimmer-30b" ? { chat_template_kwargs: { reasoning_effort: "low" } } : undefined,
    });
    const answer = await delegate.runTurn({ ...req, model: c.model, singleAttempt: true, maxTokens: Math.min(req.maxTokens ?? 512, 512), onToolStart: undefined, onToolInput: undefined });
    if (answer.stopReason === "tool_use" || answer.content.some(block => block.type === "tool_use" || block.type === "tool_result")) throw refused();
    return { ...answer, usage: { ...answer.usage, costUsd: 0 } };
  },
};
appendProvider(localGpuProvider);

export async function localGpuChoices(userId: string) {
  const c = config();
  if (!c || !owns(userId)) return [];
  const ready = await live(c);
  return [{ ref: LOCAL_GPU_ID + ":" + c.model, provider: localGpuProvider.label, model: c.model, kind: "api" as const,
    free: true, ...(ready ? {} : { unavailable: true as const, note: "Local GPU unavailable; no paid fallback." }) }];
}
