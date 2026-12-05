export const NVIDIA_BUILD_URL = "https://integrate.api.nvidia.com/v1";
export const NVIDIA_FREE_PRESET = "nvidia-build-free";

// Curated NVIDIA Build chat endpoints with documented function calling.
export const NVIDIA_FREE_MODEL_SPECS = [
  { id: "nvidia/nemotron-3.5-lightning-30b-a3b", contextWindow: 1_000_000 },
  { id: "nvidia/nemotron-3.5-bolt-e4b", contextWindow: 65_000 },
  { id: "minimaxai/minimax-m3.1-flash", contextWindow: 262_000 },
  { id: "z-ai/glm-5.3-flash", contextWindow: 1_000_000 },
  { id: "moonshotai/kimi-k3.1-pro", contextWindow: 1_048_576 },
];

export const NVIDIA_FREE_MODELS: readonly string[] = NVIDIA_FREE_MODEL_SPECS.map(({ id }) => id);

export const isNvidiaFreeConnection = (baseUrl: string, models: readonly { id: string }[]) =>
  baseUrl === NVIDIA_BUILD_URL && models.some(({ id }) => NVIDIA_FREE_MODELS.includes(id));
