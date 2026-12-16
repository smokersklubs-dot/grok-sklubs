// Wire contract for the authenticated notification history; portable and import-free.
export type HeldReason = "" | "atDesk" | "quick" | "quiet" | "kindOff" | "muted" | "noDevice" | "repeat" | "inCall";
export interface BellItem { id: number; kind: string; title: string; body: string; botId: string | null; sent: boolean; reason: HeldReason; at: number; read: boolean }
