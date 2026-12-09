/**
 * Workflow Studio (WF02) — the typed node registry shared by the server (validation, execution) and the web editor
 * (palette, inspector, icons). Pure data and pure functions only: nothing here runs a node, reads the database or
 * reaches the network. Native SKLUBOT design; no n8n code or node definitions were copied.
 *
 * Every node type declares:
 *  - its category (palette group) and icon (web/src/components/Icon.tsx name),
 *  - its config fields (the inspector form and the validation schema),
 *  - its output handles (branches: a condition has "true"/"false", a loop "each"/"done", a switch one per case),
 *  - `external`: whether it acts outside the account (send, post, pay, delete, write to an app). An external step
 *    never runs without a human approval bound to run + node + payload hash (workflow-engine.ts).
 * Labels and descriptions are i18n keys on the web side: `wf.node.<type>.label` / `wf.node.<type>.desc`.
 */

export const WORKFLOW_CATEGORIES = ["trigger", "logic", "agent", "data", "app", "human", "social", "design", "report"] as const;
export type WorkflowCategory = (typeof WORKFLOW_CATEGORIES)[number];

export const WORKFLOW_EVENT_TYPES = ["board.task_done", "board.task_blocked", "idea.resolved", "routine.run_ok", "routine.run_failed", "flow.page_changed", "flow.run_failed"] as const;
export const SOCIAL_NETWORKS = ["instagram", "facebook", "linkedin", "threads", "x", "tiktok", "youtube", "pinterest", "bluesky", "mastodon"] as const;
export const CONDITION_OPS = ["eq", "neq", "contains", "gt", "lt", "empty", "notEmpty"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export type FieldKind = "text" | "textarea" | "number" | "select" | "boolean" | "cron" | "json" | "companion" | "connector" | "multiselect" | "list";
export interface FieldDef {
  key: string;
  kind: FieldKind;
  required?: boolean;
  min?: number;
  max?: number;
  /** Characters at most (text, textarea, json, list items). */
  maxLength?: number;
  options?: readonly string[];
  /** Default value put in a new node's config. */
  default?: unknown;
  /** The value may hold {{ templates }} resolved at run time. */
  template?: boolean;
}
export interface NodeDef {
  type: string;
  category: WorkflowCategory;
  icon: string;
  fields: FieldDef[];
  /** Output handles; "out" is the single default exit. Dynamic for switch (see handlesOf). */
  handles: string[];
  /** Acts outside the account: always gated by a bound human approval. */
  external?: boolean | ((config: Record<string, unknown>) => boolean);
  /** Shows the companion (mascot) on the canvas. */
  mascot?: boolean;
  /** Safe to run again after a crash (no outside effect). Non-replayable steps fail as "uncertain" instead. */
  replayable: boolean;
  /** Default retry count for a failure (backoff 2^n). */
  retries: number;
}

const s = (key: string, o: Partial<FieldDef> = {}): FieldDef => ({ key, kind: "text", maxLength: 500, ...o });

export const NODE_DEFS: NodeDef[] = [
  // Triggers
  { type: "trigger.manual", category: "trigger", icon: "play", fields: [], handles: ["out"], replayable: true, retries: 0 },
  { type: "trigger.schedule", category: "trigger", icon: "clock", fields: [s("cron", { kind: "cron", required: true, default: "0 9 * * *", maxLength: 100 }), s("timezone", { default: "Europe/Paris", maxLength: 60 })], handles: ["out"], replayable: true, retries: 0 },
  { type: "trigger.webhook", category: "trigger", icon: "link", fields: [], handles: ["out"], replayable: true, retries: 0 },
  { type: "trigger.email", category: "trigger", icon: "mail", fields: [s("botId", { kind: "companion", required: true }), s("fromContains", { maxLength: 200 }), s("subjectContains", { maxLength: 200 })], handles: ["out"], replayable: true, retries: 0 },
  { type: "trigger.file", category: "trigger", icon: "folder", fields: [s("botId", { kind: "companion", required: true }), s("folder", { required: true, default: "uploads/", maxLength: 200 })], handles: ["out"], replayable: true, retries: 0 },
  { type: "trigger.event", category: "trigger", icon: "bolt", fields: [s("event", { kind: "select", required: true, options: WORKFLOW_EVENT_TYPES, default: "board.task_done" }), s("subjectId", { maxLength: 80 })], handles: ["out"], replayable: true, retries: 0 },
  // Logic
  { type: "logic.condition", category: "logic", icon: "branch", fields: [s("left", { required: true, template: true }), s("op", { kind: "select", options: CONDITION_OPS, default: "notEmpty", required: true }), s("right", { template: true })], handles: ["true", "false"], replayable: true, retries: 0 },
  { type: "logic.filter", category: "logic", icon: "filter", fields: [s("list", { required: true, template: true }), s("field", { maxLength: 120 }), s("op", { kind: "select", options: CONDITION_OPS, default: "notEmpty", required: true }), s("value", { template: true })], handles: ["out"], replayable: true, retries: 0 },
  { type: "logic.switch", category: "logic", icon: "split", fields: [s("value", { required: true, template: true }), s("cases", { kind: "list", required: true, max: 8, maxLength: 120, default: ["a", "b"] })], handles: ["default"], replayable: true, retries: 0 },
  { type: "logic.loop", category: "logic", icon: "repeat", fields: [s("list", { required: true, template: true }), s("maxIterations", { kind: "number", min: 1, max: 50, default: 10, required: true })], handles: ["each", "done"], replayable: true, retries: 0 },
  { type: "logic.wait", category: "logic", icon: "hourglass", fields: [s("seconds", { kind: "number", min: 1, max: 7 * 86400, default: 60, required: true })], handles: ["out"], replayable: true, retries: 0 },
  { type: "logic.merge", category: "logic", icon: "merge", fields: [], handles: ["out"], replayable: true, retries: 0 },
  // Agents
  { type: "agent.ask", category: "agent", icon: "sparkle", mascot: true, fields: [s("botId", { kind: "companion", required: true }), s("model", { maxLength: 120 }), s("instructions", { kind: "textarea", required: true, maxLength: 4000, template: true }), s("maxTokens", { kind: "number", min: 100, max: 8000, default: 1500 }), s("timeoutSec", { kind: "number", min: 10, max: 600, default: 120 })], handles: ["out"], replayable: true, retries: 2 },
  { type: "agent.delegate", category: "agent", icon: "users", mascot: true, fields: [s("botId", { kind: "companion", required: true }), s("title", { required: true, maxLength: 200, template: true }), s("description", { kind: "textarea", maxLength: 4000, template: true })], handles: ["out"], replayable: false, retries: 0 },
  // Data
  { type: "data.http", category: "data", icon: "globe", fields: [s("method", { kind: "select", options: HTTP_METHODS, default: "GET", required: true }), s("url", { required: true, maxLength: 2000, template: true }), s("headers", { kind: "json", maxLength: 4000 }), s("body", { kind: "textarea", maxLength: 20000, template: true }), s("timeoutSec", { kind: "number", min: 1, max: 60, default: 20 })], handles: ["out"],
    external: (c) => String(c.method ?? "GET").toUpperCase() !== "GET", replayable: false, retries: 1 },
  { type: "data.json", category: "data", icon: "braces", fields: [s("source", { required: true, template: true, maxLength: 500 }), s("path", { maxLength: 200 })], handles: ["out"], replayable: true, retries: 0 },
  { type: "data.csv", category: "data", icon: "table", fields: [s("mode", { kind: "select", options: ["parse", "format"], default: "parse", required: true }), s("source", { required: true, template: true, maxLength: 500 }), s("delimiter", { default: ",", maxLength: 1 })], handles: ["out"], replayable: true, retries: 0 },
  { type: "data.set", category: "data", icon: "edit", fields: [s("fields", { kind: "json", required: true, maxLength: 8000, template: true, default: { message: "{{trigger.payload}}" } })], handles: ["out"], replayable: true, retries: 0 },
  // Apps (existing connectors, existing authorization)
  { type: "app.action", category: "app", icon: "plug", fields: [s("connectorId", { kind: "connector", required: true }), s("tool", { required: true, maxLength: 120 }), s("args", { kind: "json", maxLength: 8000, template: true, default: {} }), s("readOnly", { kind: "boolean", default: false })], handles: ["out"],
    external: (c) => c.readOnly !== true, replayable: false, retries: 0 },
  // Human
  { type: "human.approval", category: "human", icon: "shield", fields: [s("message", { kind: "textarea", required: true, maxLength: 2000, template: true, default: "Valider avant de continuer ?" })], handles: ["out"], replayable: true, retries: 0 },
  // Social (draft only: never publishes)
  { type: "social.draft", category: "social", icon: "megaphone", fields: [s("title", { required: true, maxLength: 100, template: true }), s("text", { kind: "textarea", required: true, maxLength: 4000, template: true }), s("platforms", { kind: "multiselect", options: SOCIAL_NETWORKS, default: ["instagram"] }), s("altText", { kind: "textarea", maxLength: 1500, template: true })], handles: ["out"], replayable: false, retries: 0 },
  // Design / creation
  { type: "design.creation", category: "design", icon: "palette", mascot: true, fields: [s("botId", { kind: "companion", required: true }), s("title", { required: true, maxLength: 120, template: true }), s("brief", { kind: "textarea", maxLength: 4000, template: true })], handles: ["out"], replayable: false, retries: 0 },
  // Report
  { type: "report.summary", category: "report", icon: "doc", fields: [s("title", { required: true, maxLength: 120, template: true, default: "Rapport" }), s("body", { kind: "textarea", maxLength: 8000, template: true, default: "{{nodes}}" })], handles: [], replayable: true, retries: 0 },
];

const BY_TYPE = new Map(NODE_DEFS.map((d) => [d.type, d]));
export const nodeDef = (type: string): NodeDef | undefined => BY_TYPE.get(type);
export const isTriggerType = (type: string) => type.startsWith("trigger.");

/** PR #128 drafts used six kinds and no type: each maps to one registry type. */
export const LEGACY_KIND_TYPES: Record<string, string> = {
  trigger: "trigger.manual", condition: "logic.condition", agent: "agent.ask", approval: "human.approval", action: "app.action", report: "report.summary",
};

/** The output handles of a node with this config (switch: one per case, then "default"). */
export function handlesOf(type: string, config: Record<string, unknown> = {}): string[] {
  const def = nodeDef(type);
  if (!def) return [];
  if (type === "logic.switch") {
    const cases = Array.isArray(config.cases) ? config.cases : [];
    return [...cases.map((_, i) => `case_${i}`), "default"];
  }
  return def.handles;
}

export function isExternal(type: string, config: Record<string, unknown> = {}): boolean {
  const ext = nodeDef(type)?.external;
  return typeof ext === "function" ? ext(config) : !!ext;
}

/** A new node's config: every field default. */
export function defaultConfig(type: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of nodeDef(type)?.fields ?? []) if (f.default !== undefined) out[f.key] = structuredClone(f.default);
  return out;
}

const CRON_FIELD = /^(\*|\d{1,2}(-\d{1,2})?)(\/\d{1,2})?(,(\*|\d{1,2}(-\d{1,2})?)(\/\d{1,2})?)*$/;
/** A light shape check (5 fields); the server also parses it with cron.ts before activation. */
export const cronLooksValid = (v: string) => { const parts = v.trim().split(/\s+/); return parts.length === 5 && parts.every((p) => CRON_FIELD.test(p)); };

/** Validates one node's config against its type. Returns English problems (the web shows its own words per field). */
export function validateNodeConfig(type: string, config: unknown): { field: string; problem: string }[] {
  const def = nodeDef(type);
  if (!def) return [{ field: "", problem: "unknown node type" }];
  if (config !== undefined && (!config || typeof config !== "object" || Array.isArray(config))) return [{ field: "", problem: "config must be an object" }];
  const c = (config ?? {}) as Record<string, unknown>;
  const out: { field: string; problem: string }[] = [];
  const known = new Set(def.fields.map((f) => f.key));
  for (const k of Object.keys(c)) if (!known.has(k)) out.push({ field: k, problem: "unknown field" });
  for (const f of def.fields) {
    const v = c[f.key];
    const missing = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
    if (missing) { if (f.required) out.push({ field: f.key, problem: "required" }); continue; }
    const tooLong = (x: string) => f.maxLength !== undefined && x.length > f.maxLength;
    switch (f.kind) {
      case "text": case "textarea": case "companion": case "connector":
        if (typeof v !== "string") out.push({ field: f.key, problem: "must be text" });
        else if (tooLong(v)) out.push({ field: f.key, problem: "too long" });
        break;
      case "cron":
        if (typeof v !== "string" || !cronLooksValid(v)) out.push({ field: f.key, problem: "invalid cron" });
        break;
      case "number":
        if (typeof v !== "number" || !Number.isFinite(v)) out.push({ field: f.key, problem: "must be a number" });
        else if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) out.push({ field: f.key, problem: "out of range" });
        break;
      case "boolean":
        if (typeof v !== "boolean") out.push({ field: f.key, problem: "must be true or false" });
        break;
      case "select":
        if (typeof v !== "string" || !(f.options ?? []).includes(v)) out.push({ field: f.key, problem: "not an option" });
        break;
      case "multiselect":
        if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !(f.options ?? []).includes(x))) out.push({ field: f.key, problem: "not an option" });
        break;
      case "list":
        if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x.trim() || tooLong(x))) out.push({ field: f.key, problem: "invalid list" });
        else if (f.max !== undefined && v.length > f.max) out.push({ field: f.key, problem: "too many items" });
        break;
      case "json": {
        if (v === null || typeof v !== "object") { out.push({ field: f.key, problem: "must be an object" }); break; }
        let size = 0;
        try { size = JSON.stringify(v).length; } catch { out.push({ field: f.key, problem: "not JSON" }); break; }
        if (f.maxLength !== undefined && size > f.maxLength) out.push({ field: f.key, problem: "too long" });
        break;
      }
    }
  }
  return out;
}

// ── Templates: {{ path.to.value }} (no code, no eval) ───────────────────────────────────────────────────────────
const TEMPLATE = /\{\{\s*([a-zA-Z0-9_.\-[\]]+)\s*\}\}/g;

/** Reads a dotted path (a.b.0.c, a.b[0].c) from a context object; undefined when missing. */
export function readPath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean)) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

const asText = (v: unknown): string => (v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** Fills the templates of a string. A string made of one template only keeps the value's type (a list stays a list). */
export function fillTemplate(value: string, ctx: unknown): unknown {
  const only = /^\{\{\s*([a-zA-Z0-9_.\-[\]]+)\s*\}\}$/.exec(value.trim());
  if (only) return readPath(ctx, only[1]!);
  return value.replace(TEMPLATE, (_, p: string) => asText(readPath(ctx, p)));
}

/** Fills the templates in every string of a value (objects and lists, depth-limited). */
export function fillDeep(value: unknown, ctx: unknown, depth = 0): unknown {
  if (depth > 8) return value;
  if (typeof value === "string") return fillTemplate(value, ctx);
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, ctx, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, ctx, depth + 1)]));
  return value;
}

/** Evaluates a condition (no code): eq / neq / contains / gt / lt / empty / notEmpty. */
export function testCondition(left: unknown, op: string, right: unknown): boolean {
  const l = left, r = right;
  const empty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && v !== null && Object.keys(v).length === 0);
  switch (op) {
    case "eq": return asText(l) === asText(r);
    case "neq": return asText(l) !== asText(r);
    case "contains": return Array.isArray(l) ? l.map(asText).includes(asText(r)) : asText(l).toLowerCase().includes(asText(r).toLowerCase());
    case "gt": return Number(l) > Number(r);
    case "lt": return Number(l) < Number(r);
    case "empty": return empty(l);
    case "notEmpty": return !empty(l);
    default: return false;
  }
}
