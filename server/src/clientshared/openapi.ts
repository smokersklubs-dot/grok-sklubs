// Shared by the local preview and the authenticated route. No external $ref resolution.
export const specLimit = 4 * 1024 * 1024;
export const operationLimit = 40;
export function publicBase(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 &&
    /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9_~./-]*)?$/i.test(value) &&
    !/(?:\.\.|\/\.(?:\/|$)|xn--|\.(?:internal|localhost|local|lan|home|invalid|test)(?:\/|$))/i.test(value) &&
    URL.canParse(value);
}
export function operation(method: unknown, path: unknown) {
  if (typeof method !== "string" || !/^(GET|POST|PUT|PATCH|DELETE)$/.test(method) ||
      typeof path !== "string" || path.length > 200 || path.includes("..") ||
      /\/\.(?:\/|$)|\/\//.test(path) ||
      !/^\/(?:[a-zA-Z0-9._~/-]|\{[a-zA-Z0-9_.-]+\})*$/.test(path)) return null;
  return {method, path};
}
export function previewSpec(text: string) {
  if (text.length > specLimit || new TextEncoder().encode(text).length > specLimit) throw Error("size");
  const doc = JSON.parse(text);
  const legacy = doc?.swagger === "2.0";
  if ((!legacy && !/^3\.\d+\.\d+$/.test(String(doc?.openapi))) ||
      !doc.paths || typeof doc.paths !== "object" || Array.isArray(doc.paths)) throw Error("format");
  const base = legacy ? "https://" + doc.host + (doc.basePath ?? "") : doc.servers?.[0]?.url;
  const endpoints = [];
  let skipped = 0;
  for (const [path, entry] of Object.entries(doc.paths)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || "$ref" in entry || "servers" in entry) { skipped++; continue; }
    for (const [key, value] of Object.entries(entry)) {
      if (!/^(get|post|put|patch|delete|options|head|trace)$/.test(key)) continue;
      const item = operation(key.toUpperCase(),path);
      if (!item || !value || typeof value !== "object" || Array.isArray(value) || "$ref" in value || "servers" in value) { skipped++; continue; }
      endpoints.push(item);
      if (endpoints.length > 5000) throw Error("size");
    }
  }
  if (!endpoints.length) throw Error("empty");
  const title = typeof doc.info?.title === "string" ? doc.info.title : "";
  return {name:title.replace(/[^\p{L}\p{N} ._()-]/gu,"").trim().slice(0,60),
    baseUrl:publicBase(base) ? base : "", endpoints, skipped};
}
