import type { CharacterState } from "../../lib/characterState";
export type CompanionState = CharacterState | "error" | "interrupted";
export type VoiceSignal = "none" | "measured" | "estimated";
export interface LiveFrame {
 state: CompanionState;
 rendererState: Exclude<CompanionState,"happy"|"euphoric"> | "success";
 level: number;
 signal: VoiceSignal;
}
export function resolveLiveFrame(input: {
 botId: string; baseState: CharacterState; awaiting?: boolean; now?: number;
 call?: {botId: string; status: string; speaking: boolean; bargedAt?: number | null} | null;
 readVoice?: () => {kind: VoiceSignal; level: number};
}): LiveFrame;
