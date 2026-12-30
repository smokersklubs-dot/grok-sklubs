import { ownerAccountId } from "./hosted.js";
import { appendProvider, ProviderError, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { LOCAL_GPU_ID } from "./local-gpu-policy.js";
import { localGpuLabRequest } from "./local-gpu-lab-client.js";

const refused = () => new ProviderError("Local GPU is not configured, available or authorized. No remote fallback was used.", { status: 503, transient: false });
const owns = (userId?: string | null) => !!userId && ownerAccountId() === userId;

export function runLocalGpuLabTurn(req: TurnRequest, jsonObject = false): Promise<TurnResult> {
  return localGpuLabRequest(process.env, ownerAccountId(), req, jsonObject);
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
