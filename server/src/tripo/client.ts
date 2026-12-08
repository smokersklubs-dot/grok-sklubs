/**
 * Tripo OpenAPI v3 client (real) and its offline twin (simulation). Only the endpoints below are used, as documented:
 * - GET  /v3/account/balance                       https://developers.tripo3d.ai/en/docs/account
 * - POST /v3/files (multipart field "file")        https://developers.tripo3d.ai/en/docs/files
 * - POST /v3/generation/multiview-to-model          https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard
 * - GET  /v3/tasks/{task_id}                         https://developers.tripo3d.ai/en/docs/task-query
 * Envelope {"code":0,"data":{...}}; error {code,status:"error",message,suggestion,request_id}
 * (https://developers.tripo3d.ai/en/docs/error-handling). Rate limits: https://developers.tripo3d.ai/en/docs/rate-limits.
 *
 * The key travels only in the Authorization header to openapi.tripo3d.ai; output files (signed links) are fetched
 * WITHOUT it. Every error text passes through redact() so a key can never reach a response or a log.
 */
import { createHash } from "node:crypto";
import { VIEWS as VIEW_ORDER, type MultiviewParams, type View } from "./costs.js";

export const TRIPO_BASE = "https://openapi.tripo3d.ai/v3";
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface TripoBalance { balance: number; frozen: number; currency: string; balanceAmount: number | null; frozenAmount: number | null; simulated: boolean }
export type TripoStatus = "queued" | "running" | "success" | "failed" | "cancelled" | "banned" | "expired" | "unknown";
export interface TripoTask {
  status: TripoStatus; progress: number; errorCode: number | null; errorMessage: string | null;
  modelUrl: string | null; renderedImageUrl: string | null; creditsConsumed: number | null; costAmount: number | null;
  filesExpired: boolean; filesExpireAt: string | null;
}
export interface TripoApi {
  readonly simulated: boolean;
  balance(): Promise<TripoBalance>;
  upload(bytes: Uint8Array, filename: string, mime: "image/png" | "image/jpeg"): Promise<string>;
  createMultiview(params: MultiviewParams, inputs: Partial<Record<View, string>>): Promise<string>;
  task(taskId: string): Promise<TripoTask>;
  /** Fetches an output link (no key sent). Throws TripoError with httpStatus 403 on an expired link. */
  download(url: string): Promise<Uint8Array>;
}

/** Codes never retried: invalid parameter, insufficient balance, content policy, deprecated version, too complex. */
export const NO_RETRY_CODES = new Set([1004, 2010, 2008, 2015, 2018]);
/** Codes retried after Retry-After: rate limit, concurrency. */
export const RETRY_CODES = new Set([1007, 2000]);

const FRENCH: Record<number, { message: string; remedy: string }> = {
  1004: { message: "Tripo refuse un paramètre (erreur 1004).", remedy: "Vérifie les paramètres (ex. generate_parts demande texture=false et pbr=false), puis prépare une nouvelle estimation." },
  1007: { message: "Trop de requêtes vers Tripo (erreur 1007).", remedy: "Le Sklubot réessaie automatiquement après le délai demandé ; sinon, réessaie dans une minute." },
  2000: { message: "Trop de générations Tripo en parallèle (erreur 2000).", remedy: "Le Sklubot attend le délai demandé par Tripo puis réessaie." },
  2008: { message: "Tripo refuse ces images (règles de contenu, erreur 2008).", remedy: "Change les images de référence ; aucune nouvelle tentative automatique." },
  2010: { message: "Solde Tripo insuffisant (erreur 2010). Rien n'a été facturé.", remedy: "Recharge des crédits sur ton compte Tripo, puis prépare une nouvelle estimation." },
  2015: { message: "Cette version de modèle Tripo est retirée (erreur 2015).", remedy: "Choisis une version actuelle (ex. v3.5-20261108)." },
  2018: { message: "Le modèle demandé est trop complexe pour Tripo (erreur 2018).", remedy: "Simplifie les images ou baisse face_limit / la qualité, puis réessaie." },
};

export class TripoError extends Error {
  constructor(
    message: string,
    readonly remedy: string,
    readonly code: number | null = null,
    readonly httpStatus: number | null = null,
    readonly retryAfterMs: number | null = null,
    readonly requestId: string | null = null,
  ) { super(message); }
  get retryable(): boolean {
    if (this.code !== null && NO_RETRY_CODES.has(this.code)) return false;
    if (this.code !== null && RETRY_CODES.has(this.code)) return true;
    return this.httpStatus === 429;
  }
}

/** Removes every occurrence of the key (and any Bearer value) from a text. */
export function redact(text: string, key?: string): string {
  let out = String(text ?? "");
  if (key && key.length >= 4) out = out.split(key).join("[clé masquée]");
  return out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [clé masquée]").replace(/\btsk_[A-Za-z0-9_-]{8,}/g, "[clé masquée]");
}

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const s = Number(h);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export interface RealOptions { fetchImpl?: FetchLike; sleep?: (ms: number) => Promise<void>; maxRetries?: number; baseUrl?: string }

export function realTripoApi(key: string, opts: RealOptions = {}): TripoApi {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((u, i) => fetch(u, i));
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const maxRetries = opts.maxRetries ?? 4;
  const base = opts.baseUrl ?? TRIPO_BASE;

  async function once(method: string, path: string, body?: BodyInit, json = false): Promise<any> {
    const headers: Record<string, string> = { authorization: `Bearer ${key}` };
    if (json) headers["content-type"] = "application/json";
    let res: Response;
    try { res = await fetchImpl(`${base}${path}`, { method, headers, body }); }
    catch (err) { throw new TripoError(redact(`Tripo injoignable : ${(err as Error).message}`, key), "Vérifie la connexion Internet du serveur, puis réessaie.", null, null); }
    let payload: any = null;
    const text = await res.text().catch(() => "");
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
    // Most responses wrap their fields in `data`; some documented examples show them beside `code` — accept both.
    if (res.ok && payload && payload.code === 0) return { ...payload, ...(payload.data ?? {}) };
    const code = num(payload?.code);
    const known = code !== null ? FRENCH[code] : undefined;
    const upstream = redact(String(payload?.message ?? (text.slice(0, 200) || `HTTP ${res.status}`)), key);
    const suggestion = payload?.suggestion ? ` Tripo suggère : ${redact(String(payload.suggestion), key)}` : "";
    throw new TripoError(
      known ? `${known.message} (${upstream})` : `Tripo a répondu ${res.status}${code !== null ? ` / code ${code}` : ""} : ${upstream}`,
      (known?.remedy ?? (res.status === 401 ? "La clé TRIPO_API_KEY est refusée : vérifie-la dans l'environnement du serveur." : "Réessaie plus tard ; si cela persiste, lis le message et la documentation des erreurs Tripo.")) + suggestion,
      code, res.status, retryAfterMs(res), payload?.request_id ? String(payload.request_id) : null,
    );
  }

  /** Retries only on 429 / 1007 / 2000 (the request was refused, nothing created), honouring Retry-After. */
  async function call(method: string, path: string, body?: () => BodyInit, json = false): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      try { return await once(method, path, body?.(), json); }
      catch (err) {
        if (!(err instanceof TripoError) || !err.retryable || attempt >= maxRetries) throw err;
        await sleep(Math.min(err.retryAfterMs ?? 2000 * 2 ** attempt, 60_000));
      }
    }
  }

  return {
    simulated: false,
    async balance() {
      const d = await call("GET", "/account/balance");
      return { balance: num(d.balance) ?? 0, frozen: num(d.frozen) ?? 0, currency: String(d.currency ?? "USD"), balanceAmount: num(d.balance_amount), frozenAmount: num(d.frozen_amount), simulated: false };
    },
    async upload(bytes, filename, mime) {
      const d = await call("POST", "/files", () => { const f = new FormData(); f.append("file", new Blob([bytes as BlobPart], { type: mime }), filename); return f; });
      if (!d.file_token) throw new TripoError("Tripo n'a pas rendu de file_token.", "Réessaie l'envoi.");
      return String(d.file_token);
    },
    async createMultiview(params, inputs) {
      // `inputs` is an array of one-key objects, values = file_token; order does not matter, front is mandatory, ≥ 2 views
      // ("each object has exactly one key among front, left, back, right", multiview documentation, read 2026-12-08).
      const list = VIEW_ORDER.filter((v) => inputs[v]).map((v) => ({ [v]: inputs[v] as string }));
      const d = await call("POST", "/generation/multiview-to-model", () => JSON.stringify({ ...params, inputs: list }), true);
      if (!d.task_id) throw new TripoError("Tripo n'a pas rendu de task_id.", "Vérifie sur ton tableau Tripo qu'aucune tâche n'a été créée avant une nouvelle tentative.");
      return String(d.task_id);
    },
    async task(taskId) {
      if (!/^[\w-]{1,128}$/.test(taskId)) throw new TripoError("Identifiant de tâche invalide.", "—");
      return parseTask(await call("GET", `/tasks/${encodeURIComponent(taskId)}`));
    },
    async download(url) {
      if (!/^https:\/\//.test(url)) throw new TripoError("Lien de fichier Tripo invalide.", "Redemande l'état de la tâche.");
      let res: Response;
      try { res = await fetchImpl(url, { method: "GET" }); } // no Authorization: signed link on another host
      catch (err) { throw new TripoError(`Téléchargement impossible : ${redact((err as Error).message, key)}`, "Réessaie ; le lien sera redemandé à Tripo si besoin."); }
      if (!res.ok) throw new TripoError(`Téléchargement refusé (HTTP ${res.status}).`, "Le lien a peut-être expiré : il est redemandé à Tripo.", null, res.status);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

const STATUSES = new Set<TripoStatus>(["queued", "running", "success", "failed", "cancelled", "banned", "expired", "unknown"]);
export function parseTask(d: any): TripoTask {
  const s = String(d?.status ?? "unknown") as TripoStatus;
  const out = { ...(d ?? {}), ...(d?.output ?? {}) }; // output.{model_url,…} per task-query; flat in some examples
  return {
    status: STATUSES.has(s) ? s : "unknown",
    progress: Math.max(0, Math.min(100, num(d?.progress) ?? 0)),
    errorCode: num(d?.error_code), errorMessage: d?.error_message ? String(d.error_message) : null,
    modelUrl: out.model_url ? String(out.model_url) : null, renderedImageUrl: out.rendered_image_url ? String(out.rendered_image_url) : null,
    creditsConsumed: num(d?.credits_consumed), costAmount: num(d?.cost_amount),
    filesExpired: d?.files_expired === true, filesExpireAt: d?.files_expire_at ? String(d.files_expire_at) : null,
  };
}

// ── Simulation ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A minimal valid glTF 2.0 binary: one triangle. Placeholder only — never a real model. */
export function placeholderGlb(): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const bin = Buffer.from(positions.buffer);
  const gltf = {
    asset: { version: "2.0", generator: "sklubot-tripo-simulation (placeholder)" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "SIMULATION_PLACEHOLDER" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return new Uint8Array(Buffer.concat([header, jh, json, bh, bin]));
}
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/**
 * Same interface, zero network, zero credits. Each task query advances 0 → 30 → 70 → 100 (success); file links use the
 * sim:// scheme and download as a 1-triangle GLB / 1-pixel PNG. Options let tests inject failures.
 */
export function simulatedTripoApi(opts: { balance?: number; failWith?: { code: number; message: string }; stepsToSuccess?: number } = {}): TripoApi {
  const progress = new Map<string, number>();
  let n = 0;
  const steps = opts.stepsToSuccess ?? 3;
  return {
    simulated: true,
    async balance() { return { balance: opts.balance ?? 1000, frozen: 0, currency: "USD", balanceAmount: (opts.balance ?? 1000) / 100, frozenAmount: 0, simulated: true }; },
    async upload(bytes) { return `sim-file-${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`; },
    async createMultiview() {
      if (opts.failWith) throw new TripoError(FRENCH[opts.failWith.code]?.message ?? opts.failWith.message, FRENCH[opts.failWith.code]?.remedy ?? "—", opts.failWith.code, 400);
      const id = `sim-task-${Date.now().toString(36)}-${++n}`; progress.set(id, 0); return id;
    },
    async task(taskId) {
      const step = Math.min(steps, (progress.get(taskId) ?? steps - 1) + 1); progress.set(taskId, step);
      const done = step >= steps;
      return {
        status: done ? "success" : step === 1 ? "queued" : "running", progress: done ? 100 : Math.round((step / steps) * 100),
        errorCode: null, errorMessage: null,
        modelUrl: done ? `sim://${taskId}/model.glb` : null, renderedImageUrl: done ? `sim://${taskId}/render.png` : null,
        creditsConsumed: done ? 0 : null, costAmount: done ? 0 : null, filesExpired: false, filesExpireAt: null,
      };
    },
    async download(url) {
      if (!url.startsWith("sim://")) throw new TripoError("La simulation ne télécharge jamais de lien réel.", "—");
      return url.endsWith(".glb") ? placeholderGlb() : new Uint8Array(PNG_1PX);
    },
  };
}
