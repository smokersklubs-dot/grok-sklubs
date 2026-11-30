/**
 * P0-2 — a small JSON Schema validator for the artifact tools: the same schema is given to the model (the tool's
 * inputSchema) and checked by the server before anything runs (one source). Our own code, limited to the keywords our
 * schemas use, with errors in plain words the bot can act on. Keyword meanings follow JSON Schema 2020-12
 * (https://json-schema.org/draft/2020-12/json-schema-validation): type, properties, required, additionalProperties
 * (false only), enum, const, items, minItems, maxItems, minLength, maxLength, pattern, minimum, maximum. Lengths count
 * characters as the spec says (Unicode code points). Unknown keywords are ignored, as the spec allows (annotations).
 */
export interface Schema {
  $schema?: string; $id?: string; title?: string; description?: string;
  type?: "object" | "array" | "string" | "integer" | "number" | "boolean";
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: false;
  enum?: readonly unknown[]; const?: unknown; items?: Schema; minItems?: number; maxItems?: number;
  minLength?: number; maxLength?: number; pattern?: string; minimum?: number; maximum?: number;
}
/** Top-level arguments Sklubot itself adds to some tools (grounding.ts QUOTE_ARG), always accepted. */
const ALWAYS = new Set(["user_quote"]);
const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const fits = (t: Schema["type"], v: unknown) => t === undefined || (t === "number" ? typeof v === "number" && Number.isFinite(v) : t === "integer" ? Number.isInteger(v) : kind(v) === t);
const where = (path: string) => (path ? `"${path}"` : "The input");
const article = (t: string) => (/^[aeiou]/.test(t) ? `an ${t}` : `a ${t}`);

/** Every problem of `value` against `schema` (empty: valid), at most `max`. */
export function validate(schema: Schema, value: unknown, path = "", out: string[] = [], max = 10): string[] {
  if (out.length >= max) return out;
  if (!fits(schema.type, value)) { out.push(`${where(path)} must be ${article(schema.type!)}${value === undefined ? "" : `, not ${article(kind(value))}`}.`); return out; }
  if (schema.const !== undefined && value !== schema.const) out.push(`${where(path)} must be ${JSON.stringify(schema.const)}.`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${where(path)} must be one of: ${schema.enum.map((e) => JSON.stringify(e)).join(", ")}.`);
  if (typeof value === "string") {
    const n = [...value].length;
    if (schema.minLength !== undefined && n < schema.minLength) out.push(schema.minLength === 1 ? `${where(path)} is empty.` : `${where(path)} is too short (${schema.minLength} characters at least).`);
    if (schema.maxLength !== undefined && n > schema.maxLength) out.push(`${where(path)} is too long (${n} characters; ${schema.maxLength} at most).`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) out.push(`${where(path)} is not in the expected form (${schema.description ?? schema.pattern}).`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${where(path)} must be ${schema.minimum} or more.`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${where(path)} must be ${schema.maximum} or less.`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${where(path)} needs ${schema.minItems} item${schema.minItems > 1 ? "s" : ""} at least.`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${where(path)} has ${value.length} items; ${schema.maxItems} at most.`);
    if (schema.items) value.forEach((v, i) => validate(schema.items!, v, `${path}[${i}]`, out, max));
  }
  if (kind(value) === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (obj[k] === undefined) out.push(`${where(path ? `${path}.${k}` : k)} is missing.`);
    for (const [k, v] of Object.entries(obj)) {
      const sub = schema.properties?.[k];
      if (sub) { if (v !== undefined) validate(sub, v, path ? `${path}.${k}` : k, out, max); }
      else if (schema.additionalProperties === false && !(path === "" && ALWAYS.has(k))) out.push(`${where(path ? `${path}.${k}` : k)} is not a known field (known: ${Object.keys(schema.properties ?? {}).join(", ")}).`);
    }
  }
  return out.slice(0, max);
}
/** The bot's message for invalid input: every problem, then that nothing was saved. */
export const invalidInput = (problems: string[]) => ({ content: `Invalid input: ${problems.join(" ")} Nothing was saved.`, isError: true as const });
