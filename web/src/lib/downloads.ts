/**
 * What the public download page (/telecharger, DownloadPage.tsx) and the landing page (LandingApps.tsx) offer for each
 * system, read from GET /api/downloads only: no version, size or file name is written here. Pure functions, tested by
 * web/scripts/download-page.test.mjs.
 */
import type { AppDownloads, DesktopDownload, InstallMethod } from "../types";
import type { Os } from "./platform";

/** One file the visitor can download, desktop or Android, with its release's checksums and notes when known. */
export interface OfferedFile {
  os: Exclude<Os, "ios">;
  kind: DesktopDownload["kind"] | "apk";
  name: string;
  url: string;
  size: number;
  version: string;
  sha256Url?: string;
  notesUrl?: string;
}

/** The order of a system's files: the installer first (.exe, .dmg, .deb, .apk), then the others. */
const KIND_ORDER: Record<OfferedFile["kind"], number> = { exe: 0, dmg: 0, deb: 0, apk: 0, rpm: 1, AppImage: 2, zip: 3 };

/** Every file of one system, best first; none for iPhone and iPad (no app to download there). */
export function filesFor(data: AppDownloads | null | undefined, os: Os | null): OfferedFile[] {
  if (!data || !os || os === "ios") return [];
  if (os === "android") {
    const a = data.android;
    // The archived WebView (legacy) is not the Android app.
    if (!a || a.legacy) return [];
    return [{ os, kind: "apk", name: a.name ?? "sklubot.apk", url: a.url, size: a.size, version: a.version ?? "", sha256Url: a.sha256Url, notesUrl: a.notesUrl }];
  }
  return (data.desktop ?? [])
    .filter((f) => f.os === os)
    .map((f): OfferedFile => ({ os: f.os, kind: f.kind, name: f.name, url: f.url, size: f.size, version: f.version, sha256Url: f.sha256Url, notesUrl: f.notesUrl }))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
}

/** Every file of every system, for the « Tous les fichiers » table. */
export function allFiles(data: AppDownloads | null | undefined): OfferedFile[] {
  return (["windows", "mac", "linux", "android"] as const).flatMap((os) => filesFor(data, os));
}

/** The other ways to install a system's app the server lists (winget, Homebrew, apt…): none are made up here. */
export function installFor(data: AppDownloads | null | undefined, os: Os | null): InstallMethod[] {
  if (!data || !os || os === "ios") return [];
  return (data.install ?? []).filter((m) => m && m.os === os && typeof m.command === "string" && m.command.trim() && typeof m.method === "string" && m.method.trim());
}

/** Megabytes as people read them on a download page (decimal, like the systems show them), at least 1. */
export const mbOf = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

/** The file's extension as shown on its button. */
export function extOf(f: Pick<OfferedFile, "kind">): string {
  return f.kind === "AppImage" ? "AppImage" : `.${f.kind}`;
}
