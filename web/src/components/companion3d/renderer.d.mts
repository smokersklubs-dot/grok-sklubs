import type { LiveFrame } from "./live-state.mjs";
import type { CompanionProfile } from "./profile-storage.mjs";
export interface CompanionLook {
 shape: string; color: string; eyeStyle: string; accessory: string;
 energy: number; follow: boolean; blink: boolean; still: boolean;
}
export interface CompanionInput { frame: LiveFrame; look: CompanionLook; reducedMotion: boolean; profile?: CompanionProfile | null; }
export function createCompanionRenderer(host: HTMLDivElement, options: {
 read: () => CompanionInput; onFrame: (frame: LiveFrame) => void; onFailure: () => void;
}): { dispose: () => void };
