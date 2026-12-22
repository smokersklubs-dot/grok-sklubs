import { createHash } from "node:crypto";
import path from "node:path";
import { config } from "./config.js";

/**
 * Two installations of Sklubot can share one Docker (a pre-production next to the production): each only looks after its
 * own computers. A computer says which installation made it with this label: the name of the data volume, which Docker
 * keeps unique, or a fingerprint of the data folder when Sklubot runs directly on the machine. The Docker proxy reads the
 * same label (dockerproxy.ts). It is not part of the spec label: a computer made before it is never made again for it.
 */
export const INSTALL_LABEL = "sklubot.install";
export const installId = () => config.dataVolume || `dir-${createHash("sha256").update(path.resolve(config.dataDir)).digest("hex").slice(0, 16)}`;

/** What a `docker ps --no-trunc --format` line gives for ownerOf: the label, then the volumes and folders mounted. */
export const OWNER_COLUMNS = `{{.Label "${INSTALL_LABEL}"}}\t{{.Mounts}}`;

/**
 * Whose computer this is. One made before the label is told by the data it mounts (its bot's library, in the data volume
 * or folder of its installation); "unknown" when Docker names no mount: only the database can tell then.
 */
export function ownerOf(label = "", mounts = ""): "here" | "elsewhere" | "unknown" {
  if (label.trim()) return label.trim() === installId() ? "here" : "elsewhere";
  const data = mounts.split(",").map((m) => m.trim()).filter((m) => m && !m.startsWith("sklubot-home-"));
  if (!data.length) return "unknown";
  const root = path.resolve(config.dataDir) + path.sep;
  return data.some((m) => (config.dataVolume ? m === config.dataVolume : m.startsWith(root))) ? "here" : "elsewhere";
}
