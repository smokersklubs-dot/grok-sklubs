export const NVIDIA_BUILD_URL = "https://integrate.api.nvidia.com/v1";
export const NVIDIA_FREE_PRESET = "nvidia-build-free";

export const NVIDIA_FREE_MODELS: readonly string[] = [
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "z-ai/glm-5.3-flash",
  "moonshotai/kimi-k3.1-pro",
];

export const isNvidiaFreeConnection = (baseUrl: string, models: readonly { id: string }[]) =>
  baseUrl === NVIDIA_BUILD_URL && models.some(({ id }) => NVIDIA_FREE_MODELS.includes(id));
