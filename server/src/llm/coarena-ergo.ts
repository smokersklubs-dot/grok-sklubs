export const COARENA_BASE_URL = "https://coarena.ai/api/v1";
export const ERGO_MODEL = "ergo-1-0";

export function isCoarenaErgo(baseUrl: string, model: string): boolean {
  return baseUrl.replace(/\/+$/, "") === COARENA_BASE_URL && (model === ERGO_MODEL || model === `amazon/${ERGO_MODEL}`);
}

export function isCoarenaQuotaError(baseUrl: string, model: string, status: number, detail: string): boolean {
  return isCoarenaErgo(baseUrl, model) && (status === 402 || (status === 429 && /insufficient_quota|free usage is used up/i.test(detail)));
}

const schemaMaps = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
const childSchemas = new Set([
  "items", "additionalItems", "prefixItems", "contains", "additionalProperties", "unevaluatedItems", "unevaluatedProperties",
  "propertyNames", "allOf", "anyOf", "oneOf", "not", "if", "then", "else",
]);

/** Coarena's Ergo accepts maxLength 1,000,000 but rejects the 2,000,000 used by our artifact tools even on a text turn.
 * Omit larger bounds from the wire schema only. The tool handler still validates with the original schema. */
export function coarenaErgoToolSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(coarenaErgoToolSchema);
  if (!schema || typeof schema !== "object") return schema;

  return Object.fromEntries(Object.entries(schema).flatMap(([keyword, value]) => {
    if (keyword === "maxLength" && typeof value === "number" && value > 1_000_000) return [];
    if (schemaMaps.has(keyword) && value && typeof value === "object" && !Array.isArray(value)) {
      return [[keyword, Object.fromEntries(Object.entries(value).map(([name, child]) => [name, coarenaErgoToolSchema(child)]))]];
    }
    return [[keyword, childSchemas.has(keyword) ? coarenaErgoToolSchema(value) : value]];
  }));
}
