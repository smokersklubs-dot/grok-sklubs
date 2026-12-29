import { createHash } from "node:crypto";

/** Optional, deliberately separate names on a shared Docker daemon. Empty means the historical installation. */
export function computerNamespace(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (value && !/^ollobu-[a-z0-9]{1,24}$/.test(value)) throw new Error("Invalid Ollobu computer namespace.");
  return value;
}
export const resourcePrefix = (namespace: string) => namespace || "sklubot";
export const botsBridgeName = (namespace: string) => namespace ? `ob-${createHash("sha256").update(namespace).digest("hex").slice(0, 10)}` : "sklubot-bots";
/** Fail closed if a new dedicated installation would accidentally refer to the former business's resources. */
export function assertComputerScope(namespace: string, dataVolume: string, networks: string[]) {
  if (!namespace) return;
  const prefix = namespace.replaceAll("-", "_") + "_";
  if (!dataVolume.startsWith(prefix) || !/^[a-zA-Z0-9_-]{1,128}$/.test(dataVolume)) throw new Error("Dedicated computer data volume must belong to its namespace.");
  if (networks.length !== 1 || networks[0] !== `${namespace}-bots`) throw new Error("Dedicated computer network must belong to its namespace.");
}
