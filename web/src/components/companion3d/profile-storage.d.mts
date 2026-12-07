export interface CompanionProfile {
 schemaVersion: 2; shape: string; material: string; color: string;
 personality: "curious" | "calm" | "energetic"; energy: number;
 stiffness: number; damping: number; reducedMotion: boolean;
 lobes: number; softness: number; width: number; height: number; depth: number;
 eyeStyle: string; eyeSize: number; eyeSpacing: number; eyeColor: string; accessory: string;
}
export const MAX_PROFILE_BYTES: number;
export function profileKey(accountId: string,botId: string): string;
export function readCompanionProfile(storage: Storage,accountId: string,botId: string): CompanionProfile|null;
export function writeCompanionProfile(storage: Storage,accountId: string,botId: string,json: string): CompanionProfile;
export function clearCompanionProfile(storage: Storage,accountId: string,botId: string): void;
