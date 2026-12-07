/** « Mes appareils reliés » for the dev gallery (GalleryRelayLink.tsx): one device per fix to show. Development only. */
import type { RelayDevice } from "../types";
import { NOW } from "./fixtures";

const base = { arch: "x64", osRelease: "", capabilities: [] as string[], session: null, asking: null, screen: { width: 1920, height: 1080 }, locked: false };
const H = 3_600_000;

export function relayDevicesFixture(empty: boolean, lang: "fr" | "en"): RelayDevice[] {
  if (empty) return [];
  const F = lang === "fr";
  return [
    { ...base, id: "dev_g1", name: F ? "portable-lea" : "lea-laptop", platform: "win32", appVersion: "1.1.1", kind: "computer", status: "online", createdAt: NOW - 30 * 24 * H, lastSeenAt: NOW },
    { ...base, id: "dev_g2", name: F ? "imac-bureau" : "office-imac", platform: "darwin", appVersion: "1.2.0", kind: "computer", status: "paused", createdAt: NOW - 12 * 24 * H, lastSeenAt: NOW - H },
    { ...base, id: "dev_g3", name: F ? "pc-salon" : "living-room-pc", platform: "linux", appVersion: "1.2.0", kind: "computer", status: "online", locked: true, createdAt: NOW - 5 * 24 * H, lastSeenAt: NOW },
    { ...base, id: "dev_g4", name: F ? "tour-atelier" : "workshop-tower", platform: "linux", appVersion: "1.2.0", kind: "computer", status: "offline", createdAt: NOW - 3 * 24 * H, lastSeenAt: NOW - 50 * H },
  ];
}
