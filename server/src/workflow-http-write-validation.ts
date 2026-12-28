/**
 * Write mapping validation. Missing and null are different values. The request
 * resolver must complete these checks before any approval or transport call.
 */
import type { Json } from "./workflow-data.js";

export type RequiredField = { path: string; type?: "string" | "number" | "boolean" | "object" | "array"; nullable?: boolean };
type ReadRef = (pointer: string) => Json | undefined;
const fail = (message: string): never => { throw Error("Appel à un service : " + message); };
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const pathOf = (parent: string, key: string | number) => parent + "/" + String(key).replace(/~/g, "~0").replace(/\//g, "~1");
const display = (path: string) => path || "(racine)";
const pointerOK = (path: string) => path === "" || (path.startsWith("/") && !/~(?![01])/.test(path) && !path.split("/").some(part => ["__proto__", "prototype", "constructor"].includes(part.replace(/~1/g, "/").replace(/~0/g, "~"))));

export function parseRequiredFields(raw: unknown): RequiredField[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 40) return fail("40 champs obligatoires au plus.");
  const seen = new Set<string>();
  return raw.map(field => {
    if (!plain(field) || typeof field.path !== "string" || field.path.length > 1000 || !pointerOK(field.path) || seen.has(field.path)) return fail("chemin de champ obligatoire invalide ou dupliqué.");
    if (field.type !== undefined && (typeof field.type !== "string" || !["string", "number", "boolean", "object", "array"].includes(field.type))) return fail("type invalide pour " + display(field.path) + ".");
    if (field.nullable !== undefined && typeof field.nullable !== "boolean") return fail("option nullable invalide pour " + display(field.path) + ".");
    seen.add(field.path);
    return {path:field.path, ...(field.type !== undefined ? {type:field.type as RequiredField["type"]} : {}), ...(field.nullable === true ? {nullable:true} : {})};
  });
}

/** Check literal mapping references before lossy interpolation: never coerce absence to null or an empty string on a write. */
export function assertWriteReferences(value: Json, refs: RegExp, read: ReadRef, path = "", url = false): void {
  if (typeof value === "string") {
    const matches = [...value.matchAll(new RegExp(refs.source, "g"))];
    for (const match of matches) {
      const pointer = match[1]!;
      const resolved = read(pointer);
      if (resolved === undefined) fail(display(path) + " : référence " + (pointer || "(entrée)") + " absente des données reçues.");
      // A null value is valid JSON but not a meaningful component of a URL.
      if (resolved === null && (url || match[0] !== value)) fail(display(path) + " : référence " + (pointer || "(entrée)") + " nulle dans un texte.");
    }
    const unmatched = value.replace(new RegExp(refs.source, "g"), "");
    if (/\{\{\s*[\/#@]/.test(unmatched)) fail(display(path) + " : référence invalide.");
    return;
  }
  if (Array.isArray(value)) { value.forEach((v, i) => assertWriteReferences(v, refs, read, pathOf(path,i), url)); return; }
  if (value && typeof value === "object") for (const [k,v] of Object.entries(value)) assertWriteReferences(v, refs, read, pathOf(path,k), url);
}

function at(value: Json | undefined, pointer: string): Json | undefined {
  if (pointer === "") return value;
  let v = value;
  for (const part of pointer.slice(1).split("/")) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (v === null || typeof v !== "object" || (Array.isArray(v) && !/^(0|[1-9][0-9]*)$/.test(key)) || !Object.hasOwn(v,key)) return undefined;
    v = (v as Record<string, Json>)[key];
  }
  return v;
}
/** Wire validation also runs immediately before the transport (including after a durable approval). */
export function assertRequiredWriteFields(body: string | undefined, fields: readonly RequiredField[] = []): void {
  if (!fields.length) return;
  let value: Json | undefined;
  try { value = body === undefined ? undefined : JSON.parse(body); } catch { fail("corps JSON invalide."); }
  for (const field of fields) {
    const v = at(value, field.path);
    if (v === undefined) fail("champ obligatoire " + display(field.path) + " absent.");
    if (v === null) {
      if (!field.nullable) fail("champ obligatoire " + display(field.path) + " nul.");
      continue;
    }
    if (!field.type) continue;
    const type = Array.isArray(v) ? "array" : typeof v;
    if (type !== field.type || (field.type === "string" && typeof v === "string" && !v.trim()) || (field.type === "number" && typeof v === "number" && !Number.isFinite(v))) fail("champ obligatoire " + display(field.path) + " : type " + field.type + " attendu.");
  }
}
