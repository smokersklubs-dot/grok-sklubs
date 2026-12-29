/**
 * A random UUID that also works outside a secure context (hard tests 2/3): `crypto.randomUUID` only exists on
 * HTTPS/localhost, so on plain HTTP, a LAN address or a misconfigured proxy it is missing and calling it crashed
 * the video studio, silently broke adding a layer in the design studio and blocked creating a workflow.
 * `crypto.getRandomValues` has no such restriction; Math.random is the last resort (ids here are local keys,
 * nonces and clip/layer ids — never secrets or credentials).
 */
export function newUuid(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10xx
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
