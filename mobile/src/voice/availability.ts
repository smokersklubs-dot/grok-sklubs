/** iOS requires the actual native qualification flag, not just Platform.OS or a JavaScript environment variable. */
export function voiceCallAvailable(platform: string, native: {
  iosPreviewEnabled?: boolean;
  requestMicrophonePermission?: unknown;
} | null | undefined): boolean {
  if (!native) return false;
  if (platform === "android") return true;
  return platform === "ios" && native.iosPreviewEnabled === true && typeof native.requestMicrophonePermission === "function";
}
