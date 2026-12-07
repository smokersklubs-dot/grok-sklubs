import { FILE_EXT } from "../pagefiles.js";
import type { Schema } from "./schema.js";

/**
 * P0-2 — the JSON Schemas (2020-12) of the artifact tools: given to the model as the tools' inputSchema
 * (agent/pagetools.ts) and checked by the server before the tool runs (schema.ts). Kept as TypeScript objects so the
 * build carries them; each is a plain JSON Schema document (JSON.stringify gives the file).
 * The limits here are the largest plan's (pagefiles.ts pageLimits); the plan's own, smaller limits are checked after.
 */
const DRAFT = "https://json-schema.org/draft/2020-12/schema";
const EXTS = Object.keys(FILE_EXT).map((e) => `.${e}`).join(", ");
const filePath: Schema = { type: "string", minLength: 1, maxLength: 120, description: `a relative name like css/site.css, ending in ${EXTS}` };
export const artifactFilesSchema: Schema = {
  type: "array", maxItems: 20,
  description: `Optional text files next to the HTML: [{"path": "css/site.css", "content": "…"}] (${EXTS}; 20 files, 1 MB each, 5 MB in all at most; less on a free plan)`,
  items: { type: "object", additionalProperties: false, properties: { path: filePath, content: { type: "string", maxLength: 1_000_000 } }, required: ["path", "content"] },
};
export const artifactCreateSchema: Schema = {
  $schema: DRAFT, $id: "https://sklubot.local/schemas/artifact_create.json", type: "object", additionalProperties: false,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200, description: "Artifact title" },
    html: { type: "string", minLength: 1, maxLength: 2_000_000, description: "Complete HTML document" },
    files: artifactFilesSchema,
    theme: { type: "string", enum: ["atelier-zero", "brand"], description: "Optional stylesheet: \"brand\" is the owner's brand kit (CSS variables --brand-primary, --brand-accent, --brand-bg, --brand-text, --brand-font-heading, --brand-font-body), when they wrote one; \"atelier-zero\" is the OpenDesign one. Use its CSS variables in the artifact." },
  },
  required: ["title", "html"],
};
const edit: Schema = { type: "object", additionalProperties: false, properties: { find: { type: "string", minLength: 1, maxLength: 200_000, description: "exact old text, found exactly once" }, replace: { type: "string", maxLength: 2_000_000 } }, required: ["find", "replace"] };
export const artifactUpdateSchema: Schema = {
  $schema: DRAFT, $id: "https://sklubot.local/schemas/artifact_update.json", type: "object", additionalProperties: false,
  properties: {
    name: { type: "string", pattern: "^artifact-[A-Za-z0-9_-]{1,60}$", description: "the artifact's name, artifact-…" },
    version: { type: "integer", minimum: 1, description: "Optional: the version id you read (page_source / the open panel). Refused if a newer version exists." },
    changes: {
      type: "array", minItems: 1, maxItems: 20,
      description: "One entry per file to change, all applied as ONE new version (files not listed stay exactly as they are). path \"index.html\" is the artifact's HTML. Give exactly one of: edits (exact replacements, each find appearing once), content (the whole new file, or a new file), remove: true (delete a file).",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          path: { type: "string", minLength: 1, maxLength: 120, description: `index.html, or ${filePath.description}` },
          edits: { type: "array", minItems: 1, maxItems: 20, items: edit },
          content: { type: "string", maxLength: 2_000_000 },
          remove: { type: "boolean", const: true },
        },
        required: ["path"],
      },
    },
  },
  required: ["name", "changes"],
};
/** The schema as the model sees it (ToolSpec inputSchema). */
export const toolSchema = (s: Schema) => s as unknown as { type: "object"; properties: Record<string, unknown>; required?: string[] };
