/**
 * The « Production » group of the navigation (docs/experience/XFIELD-PAGES.md, owner brief « Navigation structure »):
 * the studios where the agents produce — Automatisations (Workflow Studio), Social Studio, Design Studio, Video & Motion,
 * 3D & Game, Developer Studio. Each opens its real module: a screen of the app (`?view=<slug>`) or the video studio's
 * window; a studio that has no module of its own yet opens an honest « à venir » page that links to what already exists.
 * The studios with a screen are destinations of lib/destinations.ts (its PRODUCTION list).
 *
 * Pure (no React, no store): tested by web/scripts/production.test.mjs.
 */
import type { Destination } from "./destinations.ts";

export const STUDIOS = ["workflows", "social", "design", "video", "game3d", "developer"] as const;
export type Studio = (typeof STUDIOS)[number];

/** How a studio opens: a screen of the app, or the video studio's window (VideoStudio.tsx, modal « videoStudio »). */
export type StudioTarget = { kind: "dest"; dest: Destination } | { kind: "videoStudio" };

export const STUDIO_TARGET: Record<Studio, StudioTarget> = {
  workflows: { kind: "dest", dest: "workflows" },
  social: { kind: "dest", dest: "social" },
  design: { kind: "dest", dest: "design" },
  video: { kind: "videoStudio" },
  game3d: { kind: "dest", dest: "studio3d" },
  developer: { kind: "dest", dest: "developer" },
};

/** Whether the studio is a module of its own today, or a page saying what exists and what comes (« à venir »). */
export const STUDIO_READY: Record<Studio, boolean> = { workflows: true, social: true, design: false, video: true, game3d: false, developer: false };

/** The Higgsfield 3D icon of each studio (web/public/xfield/icons/<name>-{96,192}.webp). */
export const STUDIO_ICON3D: Record<Studio, "workflow" | "social" | "design" | "video" | "game3d" | "developer"> = {
  workflows: "workflow", social: "social", design: "design", video: "video", game3d: "game3d", developer: "developer",
};

/** The studio of a destination (the sidebar marks it as the current page), or null. */
export function studioOfDestination(dest: string): Studio | null {
  const hit = (Object.entries(STUDIO_TARGET) as [Studio, StudioTarget][]).find(([, t]) => t.kind === "dest" && t.dest === dest);
  return hit ? hit[0] : null;
}

/** The words the ⌘K palette and the « Plus » sheet match for each studio. */
export const STUDIO_KEYWORDS: Record<Studio, string> = {
  workflows: "automatisations automations workflow workflows n8n flux déclencheurs triggers routines",
  social: "social studio réseaux sociaux posts publication calendrier instagram linkedin postiz",
  design: "design studio visuels maquettes brand marque open design images affiches",
  video: "vidéo video motion montage studio clips sous-titres",
  game3d: "3d jeu game three webgl scène modèle",
  developer: "développeur developer code ide terminal github dépôt",
};
