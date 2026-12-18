/**
 * The downloads shared by the landing page (landing/Downloads.tsx), the relay pages and « Mon ordinateur »: the
 * visitor's system and the best file for it from GET /api/downloads. Nothing is invented: a system without a file on
 * this server gets none.
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import type { AppDownloads } from "../types";
import { visitorOs, type Os } from "../lib/platform";
import { filesFor, mbOf } from "../lib/downloads";

export type { Os };
export { visitorOs };
export interface PickedFile { url: string; name: string; size: number; version: string }

/** The one file to offer for a system, or null: the installer first (.exe, .dmg, .deb), then the others (lib/downloads.ts). */
export function pickFile(data: AppDownloads | null, os: Os | null): PickedFile | null {
  const f = filesFor(data, os)[0];
  return f ? { url: f.url, name: f.name, size: f.size, version: f.version } : null;
}

/** GET /api/downloads once; `undefined` while it loads, `null` when it failed. */
export function useDownloads(): AppDownloads | null | undefined {
  const [data, setData] = useState<AppDownloads | null | undefined>(undefined);
  useEffect(() => { api<AppDownloads>("GET", "/downloads").then(setData, () => setData(null)); }, []);
  return data;
}

export { mbOf };
