// Download page and relay app types, re-exported by shared.ts (/telecharger, Réglages › Mes appareils reliés).
/** Where to get the relay app: built files served by this server under /download/, else the project's releases page. */
export interface RelayDownloads { files: { name: string; url: string; platform: "windows" | "mac" | "linux"; size: number }[]; releasesUrl: string }
/** One Sklubot desktop build served under /download/ (named Sklubot-<version>-<os>.<ext>). */
/** DesktopDownload/android sha256Url and notesUrl: their GitHub release's SHA256SUMS.txt and notes page. InstallMethod: another way to install a system's app (a command to copy: winget, Homebrew, apt…), listed only when the server has one. */
export interface DesktopDownload { name: string; url: string; os: "windows" | "mac" | "linux"; kind: "exe" | "zip" | "dmg" | "AppImage" | "deb" | "rpm"; size: number; version: string; sha256Url?: string; notesUrl?: string }
export interface InstallMethod { os: "windows" | "mac" | "linux" | "android"; method: string; command: string; docsUrl?: string }
/** The public download page (/telecharger): Android app, desktop builds on this server, and the releases page. android.legacy: the older « appli web Android » (android/, a WebView without dictation or voice calls) served as /download/sklubot.apk. */
export interface AppDownloads { android: { url: string; size: number; version?: string; name?: string; legacy?: boolean; sha256Url?: string; notesUrl?: string } | null; desktop: DesktopDownload[]; releasesUrl: string; install?: InstallMethod[] }
