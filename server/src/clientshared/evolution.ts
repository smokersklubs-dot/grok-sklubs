/** Shared vocabulary only. A focus changes guidance, never privileges, tool access or authority. */
export const DIMENSIONS = [
  "identity", "care", "memory", "experience", "judgment", "limits",
  "initiative", "intuition", "discernment", "responsibility", "adaptation", "collective",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export type CoachingVersion = 1 | 2;
export type Coaching = { revision: number; focus: Dimension | null; version: CoachingVersion };
export type Period = { total: number; completed: number; reviewed: number; blocked: number; averageSeconds: number | null };
export interface MethodImpact {
  id: string; botId: string; text: string; at: number; enabled: boolean;
  before: Period; after: Period; revision: string;
}
export interface Evolution {
  profile: Coaching;
  counts: Record<Dimension, number>;
  learned: string[]; shared: string[]; habits: string[]; approvals: string[];
  methods: MethodImpact[];
  current: Period; previous: Period;
  uncertain: number; corrected: number; confirmed: number; contested: number;
  milestones: { at: number; kind: "review" | "skill" | "correction" | "method" | "focus" }[];
}
export type IdentitySnapshot = {
  name: string; label: string; description: string; instructions: string;
  style: "simple" | "normal" | "challenge";
  documents: {title: string; body: string; personality: string}[];
};
export interface IdentityTimeline {
  revision: string; current: IdentitySnapshot; versions: (IdentitySnapshot & { id: number; at: number })[];
}
