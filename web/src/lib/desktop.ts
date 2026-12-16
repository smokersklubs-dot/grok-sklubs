/**
 * The Sklubot desktop app (companion/) shows this web app in its own window and adds `window.sklubotDesktop`
 * (companion/src/preload/web-preload.js). Everything here is optional: in a browser the bridge is absent and
 * these calls do nothing.
 */
import { useEffect } from "react";
import { useStore } from "../store";

/** ART-08: a creation installed as an application (companion/src/main/installed-apps.js). `id`: its page identifier. */
export interface InstalledDesktopApp { id: string; title: string; installedAt: number; shortcut: boolean }
export type InstallResult = { ok: true; shortcut: boolean } | { ok: false; reason: "invalid" | "declined" | "shortcut" | "full" | "missing" };

interface SklubotDesktop {
  isDesktop: true;
  platform: string;
  /** True in an installed application's own window (companion/src/preload/app-preload.js): no other call exists there. */
  appWindow?: boolean;
  setBadge?(n: number): void;
  focus?(): void;
  /** Present in the main window of a desktop app recent enough for ART-08. */
  apps?: {
    list(): Promise<InstalledDesktopApp[]>;
    install(id: string, title: string): Promise<InstallResult>;
    uninstall(id: string): Promise<InstallResult>;
    open(id: string): Promise<boolean>;
  };
}

declare global {
  interface Window {
    sklubotDesktop?: SklubotDesktop;
  }
}

export const desktopApp = (): SklubotDesktop | undefined => (typeof window === "undefined" ? undefined : window.sklubotDesktop);

/** Total unread messages, sent to the desktop app's tray / Dock / taskbar badge whenever it changes. */
export function useDesktopBadge(): void {
  const unread = useStore((s) => Object.values(s.bots).reduce((n, b) => n + (b.unread > 0 ? b.unread : 0), 0));
  const signedIn = useStore((s) => s.boot === "ready");
  useEffect(() => {
    desktopApp()?.setBadge?.(signedIn ? unread : 0);
  }, [unread, signedIn]);
}

/** Brings the desktop app's window back (it may be hidden in the tray). */
export function focusDesktopWindow(): void {
  desktopApp()?.focus?.();
}
