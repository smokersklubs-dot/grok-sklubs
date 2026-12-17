/**
 * « Communauté » (community.ts, communityroutes.ts, docs/COMMUNAUTE.md): wire types shared with the web app (type-only
 * on the web side). Another account's email, account id or source id is never part of them.
 */
import type { ScanFinding } from "../skillscantypes.js";

export type CommunityKind = "skill" | "app";

export interface CommunityItem {
  id: string; kind: CommunityKind; title: string; summary: string;
  /** The name the author chose to show; empty: « a member of this server ». */
  author: string;
  version: number; installs: number; updatedAt: number;
  /** Published by the signed-in account. */
  mine: boolean;
  /** The signed-in account already reported it. */
  reported: boolean;
  status: "listed" | "hidden";
  /** "reports" or "operator": shown to the author and to the operator only. */
  hiddenReason: string;
  /** Number of reports: for the operator only (0 for everyone else). */
  reports: number;
}

export interface CommunityList { items: CommunityItem[]; moderator: boolean; max: number }

/** Everything that would be installed, read before installing. */
export interface CommunityDetail {
  item: CommunityItem;
  skill?: { name: string; description: string; body: string };
  app?: { html: string; files: string[] };
  findings: ScanFinding[];
}
