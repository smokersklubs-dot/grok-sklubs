/**
 * Tripo multiview-to-model: the parameters we send and what they cost, from the official documentation only.
 * Nothing here talks to the network; the client is client.ts, the orchestration service.ts.
 *
 * Sources (read on 2026-12-08):
 * - https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard  (body, views, every parameter)
 * - https://developers.tripo3d.ai/en/docs/h35-model                              (H3.5 limits and credit table)
 * - https://developers.tripo3d.ai/en/docs/account                                (1 credit = 0.01 USD)
 */
import { createHash } from "node:crypto";

export const TRIPO_DOCS = {
  base: "https://developers.tripo3d.ai/en/docs",
  account: "https://developers.tripo3d.ai/en/docs/account",
  files: "https://developers.tripo3d.ai/en/docs/files",
  multiview: "https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard",
  h35: "https://developers.tripo3d.ai/en/docs/h35-model",
  taskQuery: "https://developers.tripo3d.ai/en/docs/task-query",
  errors: "https://developers.tripo3d.ai/en/docs/error-handling",
  rateLimits: "https://developers.tripo3d.ai/en/docs/rate-limits",
} as const;

/** 1 credit = 0.01 USD (https://developers.tripo3d.ai/en/docs/account). */
export const USD_PER_CREDIT = 0.01;

/** `model` values listed by the multiview documentation. H3.5 (v3.5-20261108) is marked Preview there. */
export const MODEL_VERSIONS = ["v3.5-20261108", "v3.1-20260211", "v3.0-20250812", "P1-20260311", "P2-20260801"] as const;
export type ModelVersion = (typeof MODEL_VERSIONS)[number];
export const H35: ModelVersion = "v3.5-20261108";

export const TEXTURE_QUALITIES = ["fast", "standard", "detailed", "extreme"] as const;
export const TEXTURE_VERSIONS = ["v3.5-20260815", "v3.0-20250812"] as const;
export const GEOMETRY_QUALITIES = ["standard", "detailed"] as const;
export const TEXTURE_ALIGNMENTS = ["original_image", "geometry"] as const;
export const ORIENTATIONS = ["default", "align_image"] as const;
export const VIEWS = ["front", "left", "back", "right"] as const;
export type View = (typeof VIEWS)[number];

/** The body of POST /v3/generation/multiview-to-model, minus `inputs` (file tokens are added at launch). */
export interface MultiviewParams {
  model: ModelVersion;
  texture?: boolean;
  pbr?: boolean;
  texture_quality?: (typeof TEXTURE_QUALITIES)[number];
  texture_version?: (typeof TEXTURE_VERSIONS)[number];
  geometry_quality?: (typeof GEOMETRY_QUALITIES)[number];
  texture_alignment?: (typeof TEXTURE_ALIGNMENTS)[number];
  orientation?: (typeof ORIENTATIONS)[number];
  face_limit?: number;
  model_seed?: number;
  texture_seed?: number;
  auto_size?: boolean;
  delight?: boolean;
  export_uv?: boolean;
  export_orientation?: string;
  compress?: "geometry";
  generate_parts?: boolean;
  upscale?: boolean;
}

/** The owner's target for Boule 01: H3.5, detailed geometry, 8K (extreme) PBR texture. 75 credits. */
export const BOULE_PRESET: MultiviewParams = {
  model: H35,
  geometry_quality: "detailed",
  texture: true,
  pbr: true,
  texture_quality: "extreme",
  texture_version: "v3.5-20260815",
};

const BOOL_KEYS = ["texture", "pbr", "auto_size", "delight", "export_uv", "generate_parts", "upscale"] as const;
const INT_KEYS = ["face_limit", "model_seed", "texture_seed"] as const;
const ENUMS: Record<string, readonly string[]> = {
  model: MODEL_VERSIONS, texture_quality: TEXTURE_QUALITIES, texture_version: TEXTURE_VERSIONS, geometry_quality: GEOMETRY_QUALITIES,
  texture_alignment: TEXTURE_ALIGNMENTS, orientation: ORIENTATIONS, compress: ["geometry"],
};
const KNOWN = new Set<string>([...BOOL_KEYS, ...INT_KEYS, ...Object.keys(ENUMS), "export_orientation"]);

export class TripoParamError extends Error {
  constructor(message: string, readonly remedy: string) { super(message); }
}

/**
 * Checks and normalises the parameters before anything is spent. Unknown keys are refused (we never send a parameter
 * the documentation does not list). Rules from the documentation:
 * - generate_parts requires texture=false AND pbr=false (else error 1004);
 * - upscale only with texture_version v3.5-20260815;
 * - H3.5 has no quad / smart_low_poly (they are not accepted here at all).
 */
export function cleanParams(raw: unknown): MultiviewParams {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TripoParamError("Les paramètres doivent être un objet.", "Envoie par exemple { \"model\": \"v3.5-20261108\" }.");
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || v === null) continue;
    if (!KNOWN.has(k)) throw new TripoParamError(`Paramètre inconnu : ${k}.`, "Retire-le : seuls les paramètres de la documentation officielle Tripo sont envoyés.");
    if ((BOOL_KEYS as readonly string[]).includes(k)) {
      if (typeof v !== "boolean") throw new TripoParamError(`${k} doit valoir true ou false.`, "Corrige la valeur.");
    } else if ((INT_KEYS as readonly string[]).includes(k)) {
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 2_147_483_647) throw new TripoParamError(`${k} doit être un entier positif.`, "Corrige la valeur.");
    } else if (k === "export_orientation") {
      if (typeof v !== "string" || !/^[\w+-]{1,32}$/.test(v)) throw new TripoParamError("export_orientation n'est pas valide.", "Corrige la valeur.");
    } else if (!ENUMS[k].includes(String(v))) {
      throw new TripoParamError(`${k} : « ${String(v)} » n'est pas une valeur documentée.`, `Valeurs possibles : ${ENUMS[k].join(", ")}.`);
    }
    out[k] = v;
  }
  if (!out.model) throw new TripoParamError("Le modèle Tripo (model) manque.", `Choisis par exemple ${H35}.`);
  const p = out as unknown as MultiviewParams;
  const texture = p.texture ?? true; // documented default
  const pbr = p.pbr ?? true; // documented default
  if (p.generate_parts && (texture || pbr)) throw new TripoParamError("generate_parts demande texture=false et pbr=false (sinon erreur Tripo 1004).", "Mets texture et pbr à false, ou retire generate_parts.");
  if (p.upscale && (p.texture_version ?? "") !== "v3.5-20260815") throw new TripoParamError("upscale n'existe qu'avec texture_version v3.5-20260815.", "Ajoute texture_version v3.5-20260815 ou retire upscale.");
  return p;
}

/** H3.5 credit table (https://developers.tripo3d.ai/en/docs/h35-model): [standard geometry, detailed geometry]. */
const H35_CREDITS: Record<"none" | (typeof TEXTURE_QUALITIES)[number], [number, number]> = {
  none: [30, 45], standard: [40, 55], fast: [40, 55], detailed: [50, 65], extreme: [60, 75],
};
export const PARTS_EXTRA_CREDITS = 30;

export interface CostEstimate {
  /** null when the documentation we hold gives no price for this model: a real launch is then refused. */
  credits: number | null;
  usd: number | null;
  detail: string;
}

export function estimateCredits(p: MultiviewParams): CostEstimate {
  if (p.model !== H35) return { credits: null, usd: null, detail: `Pas de tarif relevé pour ${p.model} (seul le tableau H3.5 est connu ici).` };
  const texture = p.texture ?? true;
  const tq = texture ? (p.texture_quality ?? "standard") : "none";
  const geo = (p.geometry_quality ?? "standard") === "detailed" ? 1 : 0;
  let credits = H35_CREDITS[tq][geo];
  const parts = p.generate_parts ? PARTS_EXTRA_CREDITS : 0;
  credits += parts;
  const detail = `H3.5, géométrie ${geo ? "detailed" : "standard"}, texture ${tq === "none" ? "aucune" : tq}${parts ? `, generate_parts +${parts}` : ""} = ${credits} crédits`;
  return { credits, usd: Math.round(credits * USD_PER_CREDIT * 100) / 100, detail };
}

/** Stable JSON (sorted keys) so the same request always gives the same hash. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** The idempotency key of a generation: the views' file hashes + the parameters. */
export function requestHash(viewHashes: Partial<Record<View, string>>, params: MultiviewParams): string {
  return createHash("sha256").update(canonical({ views: viewHashes, params })).digest("hex");
}
