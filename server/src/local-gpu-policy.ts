/** Owner-only local GPU lab. This provider never points at a commercial API. */
export const LOCAL_GPU_ID = "ollobu-gpu";
export const LOCAL_GPU_MODELS = ["minicpm5-15b", "muse-glimmer-30b", "qwen4-35b-a3b"] as const;
export type LocalGpuModel = typeof LOCAL_GPU_MODELS[number];
export const localGpuRef = (ref: string | null | undefined) => typeof ref === "string" && ref.startsWith(LOCAL_GPU_ID + ":");
export function localGpuConfig(env: Record<string, string | undefined>) {
  // Requires an isolated lab with egress disabled, not a production or general agent setting.
  if (env.OLLOBU_GPU_ENABLED !== "1" || env.OLLOBU_GPU_ISOLATED_LAB !== "1") return null;
  const model = env.OLLOBU_GPU_MODEL;
  if (!LOCAL_GPU_MODELS.includes(model as LocalGpuModel)) return null;
  const token = env.OLLOBU_GPU_TOKEN ?? "";
  const port = env.OLLOBU_GPU_PORT ?? "18081";
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token) || !/^[0-9]{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) return null;
  // Local worker or a tunnel terminating on this server. Never read a user-supplied URL.
  const base = "http://127.0.0.1:" + Number(port) + "/v1";
  return { model: model as LocalGpuModel, token, base };
}
export function gpuListsModel(body: unknown, model: LocalGpuModel): boolean {
  if (!body || typeof body !== "object" || !("data" in body) || !Array.isArray(body.data)) return false;
  return body.data.length <= 30 && body.data.some((entry: unknown) =>
    !!entry && typeof entry === "object" && "id" in entry && entry.id === model);
}
type LabTurn = {
  userId?: string | null;
  tools: readonly unknown[];
  webSearch?: boolean;
  messages: readonly { content: readonly { type: string }[] }[];
};
/** Only owner text-only turns are qualified; no tools, vision, or web search. */
export function localGpuTurnAllowed(req: LabTurn, ownerId: string | null | undefined): boolean {
  return !!ownerId && req.userId === ownerId && !req.webSearch && req.tools.length === 0
    && req.messages.every(message => message.content.every(block => block.type === "text"));
}
