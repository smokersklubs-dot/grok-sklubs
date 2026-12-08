/**
 * Tripo production service: estimate → explicit confirmation → upload → multiview_to_model → polling → immediate download.
 * Store-agnostic (the server uses SQLite, store.ts; the CLI a JSON ledger, cli.ts), so both share the same rules:
 *
 * - Spending: an estimate from the H3.5 table (costs.ts), a cap per run and a total cap (credits), a balance check
 *   before a real launch, and a confirmation token that expires. Over a cap or short of balance → refused, with a remedy.
 * - Idempotency: requestHash(views, params). While a task with the same hash is pending or succeeded, no second paid task
 *   is launched unless the owner explicitly asks "nouvelle tentative" (retry: true), which records the attempt number.
 * - Async: polling with backoff, a timeout that stops automatic polling (never cancels), resume after a restart,
 *   retries on 429/1007/2000 honouring Retry-After (client.ts), none on 1004/2010/2008.
 * - Downloads: model_url and rendered_image_url are short-lived (and outputs are deleted after 7 days,
 *   https://developers.tripo3d.ai/en/docs/task-query): downloaded at once; a 403 re-queries the task for a fresh link.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cleanParams, estimateCredits, requestHash, TripoParamError, VIEWS, type MultiviewParams, type View } from "./costs.js";
import { redact, TripoError, type TripoApi, type TripoBalance, type TripoStatus } from "./client.js";

export type TaskState =
  | "awaiting_confirmation" | "uploading" | "submitted" | TripoStatus
  | "timeout" | "interrupted" | "error" | "confirmation_expired";

export interface ViewInput { view: View; file: string; sha256: string; bytes: number; fileToken?: string }
export interface TaskRecord {
  id: string; requestHash: string; attempt: number; character: string; mode: "simulation" | "real"; state: TaskState;
  params: MultiviewParams; inputs: ViewInput[]; maxCredits: number | null; estimateCredits: number | null; estimateUsd: number | null;
  confirmHash: string | null; confirmExpires: number; tripoTaskId: string | null; progress: number;
  creditsConsumed: number | null; costAmount: number | null; errorCode: number | null; errorMessage: string | null; remedy: string | null;
  files: { model?: string; render?: string; params?: string }; downloadError: string | null;
  pollCount: number; nextPollAt: number; createdAt: number; updatedAt: number; submittedAt: number; finishedAt: number;
}
export interface TaskStore {
  insert(r: TaskRecord): void;
  update(id: string, patch: Partial<TaskRecord>): TaskRecord;
  get(id: string): TaskRecord | undefined;
  list(): TaskRecord[];
}

/** States that block a second paid launch of the same request (pending, succeeded, or uncertain). */
export const BLOCKING: ReadonlySet<TaskState> = new Set(["awaiting_confirmation", "uploading", "submitted", "queued", "running", "success", "timeout", "interrupted", "unknown"]);
/** States polled automatically. */
export const POLLED: ReadonlySet<TaskState> = new Set(["submitted", "queued", "running", "unknown"]);
const TERMINAL_TRIPO: ReadonlySet<TaskState> = new Set(["success", "failed", "cancelled", "banned", "expired"]);

export class TripoRefusal extends Error {
  constructor(message: string, readonly remedy: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export interface ServiceConfig {
  mode: "simulation" | "real";
  /** Ceiling for one generation, in credits (the request may lower it, never raise it). */
  maxCreditsPerRun: number;
  /** Ceiling for all real generations together (credits consumed, or estimated while pending). */
  maxCreditsTotal: number;
  /** Where downloads go: <outDir>/<character>/<task id>/. */
  outDir: string;
  /** Where the four views live: <viewsDir>/<character>/views/{front,left,back,right}.png */
  viewsDir: string;
  confirmTtlMs?: number;
  pollTimeoutMs?: number;
  now?: () => number;
}

export interface PrepareInput { character: string; params?: unknown; maxCredits?: number; retry?: boolean; views?: Partial<Record<View, string>> }
export interface Prepared { task: PublicTask; confirmToken: string; balance: TripoBalance | null; estimate: { credits: number | null; usd: number | null; detail: string }; spentCredits: number }

export type PublicTask = Omit<TaskRecord, "confirmHash"> & { confirmationPending: boolean };
export const publicTask = (r: TaskRecord): PublicTask => { const { confirmHash, ...rest } = r; return { ...rest, confirmationPending: !!confirmHash && r.state === "awaiting_confirmation" }; };

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const CHARACTER = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function createTripoService(store: TaskStore, api: () => TripoApi, cfg: ServiceConfig) {
  const now = cfg.now ?? Date.now;
  const confirmTtl = cfg.confirmTtlMs ?? 15 * 60_000;
  const pollTimeout = cfg.pollTimeoutMs ?? 45 * 60_000;

  /** Credits counted against the total cap: consumed when known, else the estimate while the task may still charge. */
  function spentCredits(): number {
    let n = 0;
    for (const r of store.list()) {
      if (r.mode !== "real") continue;
      if (r.creditsConsumed !== null) n += r.creditsConsumed;
      else if (BLOCKING.has(r.state) && r.state !== "awaiting_confirmation" && r.state !== "success") n += r.estimateCredits ?? 0;
    }
    return n;
  }

  function readViews(character: string, given?: Partial<Record<View, string>>): ViewInput[] {
    const out: ViewInput[] = [];
    for (const view of VIEWS) {
      const file = given?.[view] ?? path.join(cfg.viewsDir, character, "views", `${view}.png`);
      let bytes: Buffer;
      try { bytes = readFileSync(file); } catch { continue; }
      if (bytes.length > 20 * 1024 * 1024) throw new TripoRefusal(`La vue ${view} dépasse 20 Mo (limite Tripo).`, "Réduis l'image (PNG ou JPEG ≤ 20 Mo).");
      const png = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
      if (!png && !jpg) throw new TripoRefusal(`La vue ${view} n'est ni PNG ni JPEG.`, "Fournis une image PNG ou JPEG.");
      out.push({ view, file, sha256: sha(bytes), bytes: bytes.length });
    }
    if (!out.some((v) => v.view === "front")) throw new TripoRefusal("La vue de face (front) manque.", `Ajoute ${path.join(cfg.viewsDir, character, "views", "front.png")}.`);
    if (out.length < 2) throw new TripoRefusal("Il faut au moins deux vues (dont la face).", "Ajoute au moins une vue gauche, dos ou droite.");
    return out;
  }

  function checkCaps(estimate: number | null, maxCredits: number | undefined) {
    if (cfg.mode !== "real") return;
    if (estimate === null) throw new TripoRefusal("Le coût de ce modèle n'est pas connu ici : lancement réel refusé.", "Utilise le modèle v3.5-20261108 (tarif H3.5 documenté) ou la simulation.");
    const perRun = Math.min(cfg.maxCreditsPerRun, maxCredits ?? Infinity);
    if (estimate > perRun) throw new TripoRefusal(`Estimation ${estimate} crédits au-dessus du plafond par génération (${perRun}).`, "Relève le plafond (--max-credits ou TRIPO_MAX_CREDITS_PER_RUN) ou baisse la qualité.", 402, { estimate, cap: perRun });
    const spent = spentCredits();
    if (spent + estimate > cfg.maxCreditsTotal) throw new TripoRefusal(`Plafond total atteint : ${spent} crédits déjà engagés + ${estimate} > ${cfg.maxCreditsTotal}.`, "Relève TRIPO_MAX_CREDITS_TOTAL si tu le décides, ou attends la fin des tâches en cours.", 402, { estimate, spent, cap: cfg.maxCreditsTotal });
  }

  async function checkBalance(estimate: number | null): Promise<TripoBalance | null> {
    const b = await api().balance();
    if (cfg.mode === "real" && estimate !== null && b.balance < estimate) {
      throw new TripoRefusal(`Solde Tripo insuffisant : ${b.balance} crédits disponibles, ${estimate} nécessaires.`, "Recharge ton compte Tripo puis prépare une nouvelle estimation. Rien n'a été dépensé.", 402, { balance: b.balance, estimate });
    }
    return b;
  }

  function sameRequest(hash: string, excludeId?: string) { return store.list().filter((r) => r.requestHash === hash && r.id !== excludeId && r.mode === cfg.mode); }

  async function prepare(input: PrepareInput): Promise<Prepared> {
    if (!CHARACTER.test(input.character ?? "")) throw new TripoRefusal("Nom de personnage invalide.", "Utilise un identifiant comme boule-01.");
    let params: MultiviewParams;
    try { params = cleanParams(input.params ?? {}); } catch (e) { if (e instanceof TripoParamError) throw new TripoRefusal(e.message, e.remedy); throw e; }
    const inputs = readViews(input.character, input.views);
    const hash = requestHash(Object.fromEntries(inputs.map((v) => [v.view, v.sha256])), params);
    const est = estimateCredits(params);
    const previous = sameRequest(hash);
    const blocking = previous.filter((r) => BLOCKING.has(r.state) && r.state !== "awaiting_confirmation");
    if (blocking.length && !input.retry) {
      const b = blocking[blocking.length - 1];
      throw new TripoRefusal(
        b.state === "success" ? "Cette génération (mêmes vues, mêmes paramètres) a déjà réussi : aucune nouvelle dépense." : `Cette génération est déjà en cours (état ${b.state}) : aucune seconde tâche payante.`,
        "Consulte la tâche existante. Pour payer une nouvelle version quand même, demande explicitement une « nouvelle tentative » (retry).",
        409, { existing: publicTask(b) },
      );
    }
    checkCaps(est.credits, input.maxCredits);
    const balance = await checkBalance(est.credits);
    // A previous unconfirmed estimate of the same request is replaced by this one (its token stops working).
    for (const r of previous) if (r.state === "awaiting_confirmation") store.update(r.id, { state: "confirmation_expired", confirmHash: null, updatedAt: now() });
    const attempt = previous.reduce((m, r) => (r.state === "confirmation_expired" || r.state === "awaiting_confirmation" ? m : Math.max(m, r.attempt)), 0) + 1;
    const token = randomBytes(16).toString("hex");
    const t = now();
    const record: TaskRecord = {
      id: `tripo_${randomUUID()}`, requestHash: hash, attempt, character: input.character, mode: cfg.mode, state: "awaiting_confirmation",
      params, inputs, maxCredits: Number.isFinite(input.maxCredits) ? Number(input.maxCredits) : null, estimateCredits: est.credits, estimateUsd: est.usd, confirmHash: sha(token), confirmExpires: t + confirmTtl,
      tripoTaskId: null, progress: 0, creditsConsumed: null, costAmount: null, errorCode: null, errorMessage: null, remedy: null,
      files: {}, downloadError: null, pollCount: 0, nextPollAt: 0, createdAt: t, updatedAt: t, submittedAt: 0, finishedAt: 0,
    };
    store.insert(record);
    return { task: publicTask(record), confirmToken: token, balance, estimate: est, spentCredits: spentCredits() };
  }

  function fail(id: string, err: unknown, state: TaskState): TaskRecord {
    const e = err instanceof TripoError || err instanceof TripoRefusal ? err : null;
    return store.update(id, {
      state, errorCode: err instanceof TripoError ? err.code : null,
      errorMessage: redact(e ? e.message : (err as Error)?.message ?? String(err)), remedy: e ? e.remedy : "Lis le message, puis prépare une nouvelle estimation.",
      updatedAt: now(), finishedAt: now(), confirmHash: null,
    });
  }

  async function confirm(id: string, token: string): Promise<PublicTask> {
    const r = store.get(id);
    if (!r) throw new TripoRefusal("Tâche inconnue.", "Prépare une estimation d'abord.", 404);
    if (r.state !== "awaiting_confirmation" || !r.confirmHash) throw new TripoRefusal(`Cette tâche n'attend pas de confirmation (état ${r.state}).`, "Prépare une nouvelle estimation.", 409);
    const given = Buffer.from(sha(String(token ?? "")), "hex"), want = Buffer.from(r.confirmHash, "hex");
    if (!timingSafeEqual(given, want)) throw new TripoRefusal("Jeton de confirmation incorrect.", "Utilise le jeton rendu par l'estimation.", 403);
    if (now() > r.confirmExpires) { store.update(id, { state: "confirmation_expired", confirmHash: null, updatedAt: now() }); throw new TripoRefusal("Confirmation expirée.", "Prépare une nouvelle estimation (le solde et les plafonds seront revérifiés).", 409); }
    // Re-check everything at the last moment: another launch may have happened since the estimate.
    const others = sameRequest(r.requestHash, r.id).filter((o) => BLOCKING.has(o.state) && o.state !== "awaiting_confirmation" && o.attempt >= r.attempt);
    if (others.length) throw new TripoRefusal("Une tâche identique a été lancée entre-temps.", "Consulte-la ; demande une nouvelle tentative si tu veux vraiment repayer.", 409);
    try { checkCaps(r.estimateCredits, r.maxCredits ?? undefined); await checkBalance(r.estimateCredits); }
    catch (e) { fail(id, e, "error"); throw e; }
    store.update(id, { state: "uploading", confirmHash: null, updatedAt: now() });
    const tokens: Partial<Record<View, string>> = {};
    const inputs: ViewInput[] = [];
    try {
      for (const v of r.inputs) {
        const bytes = readFileSync(v.file);
        if (sha(bytes) !== v.sha256) throw new TripoRefusal(`La vue ${v.view} a changé depuis l'estimation.`, "Prépare une nouvelle estimation.");
        const ft = await api().upload(new Uint8Array(bytes), path.basename(v.file), v.file.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
        tokens[v.view] = ft; inputs.push({ ...v, fileToken: ft });
      }
    } catch (e) { fail(id, e, "error"); throw e; } // nothing was created on Tripo: no charge
    let taskId: string;
    try { taskId = await api().createMultiview(r.params, tokens); }
    catch (e) {
      // A refusal with an error envelope means no task was created; a lost connection is uncertain.
      const known = e instanceof TripoError && e.httpStatus !== null;
      const rec = fail(id, e, known ? "error" : "interrupted");
      if (!known) store.update(id, { remedy: "La connexion a été perdue pendant le lancement : vérifie sur ton tableau Tripo qu'aucune tâche n'a été créée avant une nouvelle tentative." });
      throw e instanceof TripoError ? new TripoRefusal(rec.errorMessage ?? e.message, e.remedy, e.httpStatus === 403 ? 402 : 502) : e;
    }
    const t = now();
    const saved = store.update(id, { state: "submitted", tripoTaskId: taskId, inputs, submittedAt: t, updatedAt: t, nextPollAt: t });
    writeParamsFile(saved);
    return publicTask(saved);
  }

  function taskDir(r: TaskRecord) { return path.join(cfg.outDir, r.character, r.id); }
  function writeParamsFile(r: TaskRecord) {
    const dir = taskDir(r); mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "params-result.json");
    const { confirmHash, ...doc } = r;
    writeFileSync(file, JSON.stringify({ ...doc, files: { ...r.files, params: file }, note: r.mode === "simulation" ? "SIMULATION : aucun appel réseau, aucun crédit, GLB de remplacement." : undefined }, null, 2));
    return file;
  }

  async function downloadOutputs(r: TaskRecord, modelUrl: string | null, renderUrl: string | null): Promise<TaskRecord> {
    const dir = taskDir(r); mkdirSync(dir, { recursive: true });
    const files = { ...r.files };
    let error: string | null = null;
    for (const [kind, url0, name] of [["model", modelUrl, "model.glb"], ["render", renderUrl, "render.png"]] as const) {
      if (files[kind] || !url0) continue;
      let url = url0;
      for (let tries = 0; tries < 2; tries++) {
        try { const bytes = await api().download(url); const f = path.join(dir, name); writeFileSync(f, bytes); files[kind] = f; break; }
        catch (e) {
          error = redact((e as Error).message);
          if (e instanceof TripoError && e.httpStatus === 403 && r.tripoTaskId && tries === 0) {
            const fresh = await api().task(r.tripoTaskId); // short-lived link: ask for a fresh one
            const next = kind === "model" ? fresh.modelUrl : fresh.renderedImageUrl;
            if (next) { url = next; continue; }
          }
          break;
        }
      }
    }
    if (files.model && (files.render || !renderUrl)) error = null;
    const saved = store.update(r.id, { files, downloadError: error, updatedAt: now() });
    saved.files.params = writeParamsFile(saved);
    return store.update(r.id, { files: saved.files });
  }

  /** One status query (and downloads on success). Never throws for a Tripo hiccup: the record carries the error. */
  async function poll(id: string, force = false): Promise<PublicTask> {
    let r = store.get(id);
    if (!r) throw new TripoRefusal("Tâche inconnue.", "—", 404);
    if (!r.tripoTaskId) return publicTask(r);
    const needsFiles = r.state === "success" && (!r.files.model || !r.files.render);
    if (!POLLED.has(r.state) && !needsFiles && !(force && r.state === "timeout")) return publicTask(r);
    if (!force && r.nextPollAt > now()) return publicTask(r);
    const t = now();
    if (!force && POLLED.has(r.state) && r.submittedAt && t - r.submittedAt > pollTimeout) {
      return publicTask(store.update(id, { state: "timeout", remedy: "Tripo met plus de temps que prévu. Rien n'est annulé : clique sur « Vérifier » pour reprendre le suivi.", updatedAt: t }));
    }
    try {
      const info = await api().task(r.tripoTaskId);
      const pollCount = r.pollCount + 1;
      const delay = Math.min(5000 * 1.5 ** Math.min(pollCount, 10), 60_000);
      r = store.update(id, {
        state: info.status, progress: info.progress, pollCount, nextPollAt: t + delay, updatedAt: t,
        creditsConsumed: info.creditsConsumed ?? r.creditsConsumed, costAmount: info.costAmount ?? r.costAmount,
        errorCode: info.errorCode, errorMessage: info.errorMessage ? redact(info.errorMessage) : null,
        remedy: info.status === "failed" || info.status === "cancelled" ? "Tâche non facturée par Tripo (échec/annulation). Tu peux demander une nouvelle tentative." : info.status === "banned" ? "Tripo a refusé ce contenu : change les images." : info.status === "expired" ? "Les fichiers ont expiré chez Tripo (7 jours)." : null,
        finishedAt: TERMINAL_TRIPO.has(info.status) ? t : 0,
        // Failed / cancelled tasks are not charged (task-query documentation).
        ...(info.status === "failed" || info.status === "cancelled" ? { creditsConsumed: info.creditsConsumed ?? 0 } : {}),
      });
      if (info.status === "success") {
        if (info.filesExpired) r = store.update(id, { downloadError: "Fichiers expirés chez Tripo.", remedy: "Les sorties sont supprimées après 7 jours : relance une génération si nécessaire." });
        else r = await downloadOutputs(r, info.modelUrl, info.renderedImageUrl);
      } else writeParamsFile(r);
    } catch (e) {
      const wait = e instanceof TripoError && e.retryAfterMs !== null ? e.retryAfterMs : 30_000;
      r = store.update(id, { nextPollAt: now() + wait, downloadError: null, errorMessage: redact((e as Error).message), remedy: e instanceof TripoError ? e.remedy : "Nouvel essai automatique.", updatedAt: now() });
    }
    return publicTask(r);
  }

  /** After a restart: uploads cut in the middle become "interrupted" (uncertain); pending tasks are polled again. */
  function resume(): { polled: number; interrupted: number } {
    let interrupted = 0, polled = 0;
    for (const r of store.list()) {
      if (r.state === "uploading") { fail(r.id, new TripoRefusal("Le serveur s'est arrêté pendant l'envoi vers Tripo.", "Vérifie sur ton tableau Tripo qu'aucune tâche n'a été créée, puis demande une nouvelle tentative si besoin."), "interrupted"); interrupted++; }
      else if (POLLED.has(r.state) || (r.state === "success" && !r.files.model)) { store.update(r.id, { nextPollAt: now() }); polled++; }
    }
    return { polled, interrupted };
  }

  async function tick(): Promise<number> {
    let n = 0;
    for (const r of store.list()) {
      if (!r.tripoTaskId || r.mode !== cfg.mode) continue;
      if (POLLED.has(r.state) || (r.state === "success" && !r.files.model && !r.downloadError?.includes("expirés"))) {
        if (r.nextPollAt <= now()) { await poll(r.id); n++; }
      }
    }
    return n;
  }

  const hasActive = () => store.list().some((r) => r.mode === cfg.mode && r.tripoTaskId && (POLLED.has(r.state) || (r.state === "success" && !r.files.model)));

  return { prepare, confirm, poll, resume, tick, hasActive, spentCredits, cfg, balance: () => api().balance(), list: () => store.list().map(publicTask) };
}
export type TripoService = ReturnType<typeof createTripoService>;

/** A JSON-file store (the CLI's ledger). */
export function jsonFileStore(file: string): TaskStore {
  const load = (): TaskRecord[] => { try { return JSON.parse(readFileSync(file, "utf8")).tasks ?? []; } catch { return []; } };
  const save = (tasks: TaskRecord[]) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ tasks }, null, 2)); };
  return {
    insert(r) { const all = load(); all.push(r); save(all); },
    update(id, patch) { const all = load(); const i = all.findIndex((x) => x.id === id); if (i < 0) throw new Error(`unknown task ${id}`); all[i] = { ...all[i], ...patch }; save(all); return all[i]; },
    get(id) { return load().find((x) => x.id === id); },
    list() { return load(); },
  };
}
