/**
 * The « Appel à un service » block (HTTP) of the workflow runner (workflow-runner.ts).
 *
 * Operation, stored in an action node's config: { operation: { kind: "http", method, url, headers?, body?, credentialId?,
 * timeoutMs?, retries?, retryDelayMs?, continueOnFail? } }
 *  - url: https only (http only when this server allows private fetches, i.e. tests); « {{/json/pointer}} » parts are
 *    replaced by the matching value of the block's input, URL-encoded.
 *  - body: { mode: "none" } (default), { mode: "input" } (the block's input as JSON), or { mode: "json", value } where any
 *    string « {{/pointer}} » is replaced by the input's value (a whole-string reference keeps its JSON type).
 *  - credentialId: a key from workflow-credentials.ts, added only when the URL's host is the key's host.
 *  - retries (0–5, default 2): a network error, a timeout, 429 or 5xx is tried again after retryDelayMs × 2^n
 *    (default 1 s, at most 30 s; a Retry-After of 30 s or less is honoured). Other answers are final.
 *  - timeoutMs (1–30 s, default 15 s) per attempt. Redirects are not followed (a 3xx is the answer).
 * Requests go through the outbound guard (net.ts: never this server's own or a private network).
 * The answer becomes the block's output: { status, ok, contentType, body } (JSON when the answer is JSON, else text),
 * at most 1 MB read. A non-2xx final answer fails the block unless continueOnFail is set.
 */
import { fetchProblem, guardedFetch } from "./net.js";
import { boundedJson, type Json } from "./workflow-data.js";
import { workflowCredentials } from "./workflow-credentials.js";
import { assertRequiredWriteFields, assertWriteReferences, parseRequiredFields, type RequiredField } from "./workflow-http-write-validation.js";
import { collectHttpPages, parseHttpPagination, type HttpPagination } from "./workflow-http-pagination.js";
import { stableReferencesIn, stableWorkflowPointer, staticWorkflowHttpsAddress, WORKFLOW_REF, WORKFLOW_WHOLE_REF } from "./workflow-reference.js";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
export interface HttpOperation {
  kind: "http"; method: HttpMethod; url: string; headers: Record<string, string>;
  body: { mode: "none" } | { mode: "input" } | { mode: "json"; value: Json };
  credentialId: string | null; timeoutMs: number; retries: number; retryDelayMs: number; continueOnFail: boolean;
  requiredFields?: RequiredField[];
  pagination?: HttpPagination;
}
export interface HttpAttempt { attempt: number; status: number | null; ms: number; error: string | null }
export interface HttpResult { output: Json; attempts: HttpAttempt[]; failed: string | null; secrets: string[]; /** A write whose outcome is unknown: it may have been applied, and it is never repeated. */ uncertain: boolean }

const MAX_READ = 1_000_000;
const FORBIDDEN_HEADERS = new Set(["host", "content-length", "transfer-encoding", "connection", "cookie", "upgrade", "te", "trailer", "proxy-authorization", "authorization"]);
const allowPrivate = () => process.env.ALLOW_PRIVATE_FETCH === "1" || process.env.ALLOW_PRIVATE_FETCH === "true";
const bad = (m: string): never => { throw new Error(`Appel à un service : ${m}`); };
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, min: number, max: number, fallback: number) => {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) bad("un réglage chiffré est hors limites.");
  return v as number;
};

/** Strict parse of the stored operation (also used by the editor's checks and the run preview). */
export function parseHttpOperation(raw: unknown): HttpOperation {
  if (!plain(raw) || raw.kind !== "http") return bad("opération invalide.");
  const method = String(raw.method ?? "GET").toUpperCase();
  if (!(HTTP_METHODS as readonly string[]).includes(method)) bad("méthode inconnue.");
  const url = String(raw.url ?? "").trim();
  if (!url || url.length > 2000) bad("indique l'adresse du service (2000 caractères au plus).");
  const headers: Record<string, string> = {};
  if (raw.headers !== undefined) {
    if (!plain(raw.headers) || Object.keys(raw.headers).length > 20) bad("les en-têtes sont une liste de 20 noms et valeurs au plus.");
    for (const [k, v] of Object.entries(raw.headers as Record<string, unknown>)) {
      if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || FORBIDDEN_HEADERS.has(k.toLowerCase())) bad(`l'en-tête ${k.slice(0, 60)} n'est pas permis (les clés vont dans une clé enregistrée).`);
      if (typeof v !== "string" || v.length > 2000 || /[\r\n]/.test(v)) bad(`l'en-tête ${k} a une valeur invalide.`);
      headers[k] = v as string;
    }
  }
  let body: HttpOperation["body"] = { mode: "none" };
  if (raw.body !== undefined) {
    if (!plain(raw.body)) bad("corps invalide.");
    const b = raw.body as Record<string, unknown>;
    if (b.mode === "none") body = { mode: "none" };
    else if (b.mode === "input") body = { mode: "input" };
    else if (b.mode === "json") body = { mode: "json", value: boundedJson(b.value ?? null) };
    else bad("type de corps invalide.");
  }
  if (body.mode !== "none" && method === "GET") bad("un appel GET n'a pas de corps.");
  const requiredFields = parseRequiredFields(raw.requiredFields);
  if (requiredFields.length && (method === "GET" || body.mode === "none")) bad("les champs obligatoires exigent un corps JSON d’écriture.");
  const credentialId = raw.credentialId === undefined || raw.credentialId === null || raw.credentialId === "" ? null : String(raw.credentialId);
  if (credentialId !== null && !/^[A-Za-z0-9_-]{1,80}$/.test(credentialId)) bad("référence de clé invalide.");
  if (raw.continueOnFail !== undefined && typeof raw.continueOnFail !== "boolean") bad("« continuer en cas d'échec » invalide.");
  const pagination = raw.pagination === undefined ? undefined : parseHttpPagination(raw.pagination);
  if (pagination && (method !== "GET" || raw.continueOnFail === true)) bad("la pagination exige une lecture GET sans continuation sur échec.");
  return {
    ...(pagination ? { pagination } : {}),
    ...(requiredFields.length ? { requiredFields } : {}),
    kind: "http", method: method as HttpMethod, url, headers, body, credentialId,
    timeoutMs: int(raw.timeoutMs, 1000, 30_000, 15_000), retries: int(raw.retries, 0, 5, 2), retryDelayMs: int(raw.retryDelayMs, 100, 30_000, 1000),
    continueOnFail: raw.continueOnFail === true,
  };
}

/** Values of the blocks already run in this run, by label: « {{@Étape/a/b}} » reads from one of them, not only from the block before. */
export type Named = Record<string, Json>;
export function lookupWorkflowReference(input: Json, pointer: string, named?: Named, byId?: Named): Json | undefined {
  if(pointer.startsWith("#")){
    const ref=stableWorkflowPointer(pointer);
    if(!ref||!byId||!Object.prototype.hasOwnProperty.call(byId,ref.nodeId))return undefined;
    return lookupWorkflowReference(byId[ref.nodeId]!,ref.path);
  }
  if (pointer.startsWith("@")) {
    const cut = pointer.indexOf("/");
    const label = (cut < 0 ? pointer.slice(1) : pointer.slice(1, cut)).trim();
    if (!named || !Object.prototype.hasOwnProperty.call(named, label)) return undefined;
    return lookupWorkflowReference(named[label]!, cut < 0 ? "" : pointer.slice(cut));
  }
  if (pointer === "") return input;
  if(!pointer.startsWith("/"))return undefined;
  let v: Json = input;
  for (const raw of pointer.slice(1).split("/")) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (["__proto__", "prototype", "constructor"].includes(key)) return undefined;
    if(Array.isArray(v)&&(!/^(0|[1-9]\d*)$/.test(key)||!Number.isSafeInteger(Number(key))))return undefined;
    if (v === null || typeof v !== "object" || !Object.prototype.hasOwnProperty.call(v, key)) return undefined;
    v = (v as Record<string, Json>)[key]!;
  }
  return v;
}
const text = (v: Json | undefined) => v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);

/**
 * « {{/a/b}} » in the address: the value, URL-encoded (a missing value fails the block). A reference that opens the
 * address (« {{/site}} » or « {{/site}}/status ») supplies its start, scheme and site included, so it is inserted as is;
 * the result is then checked like any address (https only, no credentials in it).
 */
export function fillUrl(template: string, input: Json, named?: Named, byId?: Named): string {
  if(stableReferencesIn(template).length&&!staticWorkflowHttpsAddress(template))bad("une référence de bloc exige une adresse HTTPS fixe.");
  const out = template.trim().replace(WORKFLOW_REF, (_m, p: string, offset: number) => {
    const v = lookupWorkflowReference(input, p, named, byId);
    if (v === undefined) bad(`l'adresse utilise ${p || "l'entrée"}, absent des données reçues.`);
    return offset === 0 ? text(v).trim() : encodeURIComponent(text(v));
  });
  let url: URL;
  try { url = new URL(out); } catch { return bad("l'adresse n'est pas une adresse web valide."); }
  if (url.protocol !== "https:" && !(allowPrivate() && url.protocol === "http:")) bad("l'adresse doit commencer par https://.");
  if (url.username || url.password) bad("mets les clés dans une clé enregistrée, pas dans l'adresse.");
  return url.toString();
}
/** JSON body: a string that is exactly « {{/p}} » takes the value with its type; other references are written as text. */
export function fillJson(value: Json, input: Json, named?: Named, byId?: Named): Json {
  if (typeof value === "string") {
    stableReferencesIn(value); // malformed stable pointers are never sent as literal text
    const resolve=(p:string)=>{
      const v=lookupWorkflowReference(input,p,named,byId);
      if(p.startsWith("#")&&v===undefined)bad(`la référence de bloc ${p} est absente des données actives.`);
      return v;
    };
    const whole = WORKFLOW_WHOLE_REF.exec(value);
    if (whole) { const v = resolve(whole[1]!); return v === undefined ? null : v; }
    return value.replace(WORKFLOW_REF, (_m, p: string) => text(resolve(p)));
  }
  if (Array.isArray(value)) return value.map((v) => fillJson(v, input, named, byId));
  if (value && typeof value === "object") { const out: Record<string, Json> = {}; for (const [k, v] of Object.entries(value)) out[k] = fillJson(v, input, named, byId); return out; }
  return value;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new Error("stopped")); return; }
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(new Error("stopped")); }, { once: true });
});
async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > MAX_READ) { await reader.cancel().catch(() => {}); bad("la réponse dépasse 1 Mo."); }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
const retryable = (status: number) => status === 429 || status >= 500;
/** Only a read may be repeated freely: a write that may have reached the service is never sent a second time. */
const repeatable = (method: HttpMethod) => method === "GET";
/** The request provably never left this server (refused connection, unknown host, blocked address): safe to try again. */
function neverSent(err: unknown): boolean {
  for (let e: any = err, i = 0; e && i < 5; e = e.cause, i++) {
    if (["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH"].includes(String(e.code ?? ""))) return true;
  }
  return false;
}
export const UNCERTAIN_WRITE = "résultat incertain : l'écriture a peut-être été faite, elle n'est pas relancée. Vérifie dans le service avant de recommencer.";

export interface ResolvedRequest { op: HttpOperation; url: string; bodyText: string | undefined }
/** The exact request this block would send for this input: address filled, body written. No network, no key. */
export function resolveRequest(rawOp: unknown, input: Json, named?: Named, byId?: Named): ResolvedRequest {
  const op = parseHttpOperation(rawOp);
  if(op.body.mode==="json"&&stableReferencesIn(op.body.value).length&&!staticWorkflowHttpsAddress(op.url))bad("une référence de bloc exige une adresse HTTPS fixe.");
  if (op.method !== "GET") {
    const read = (pointer: string) => lookupWorkflowReference(input, pointer, named, byId);
    assertWriteReferences(op.url, WORKFLOW_REF, read, "/url", true);
    if (op.body.mode === "json") assertWriteReferences(op.body.value, WORKFLOW_REF, read, "/body");
  }
  const url = fillUrl(op.url, input, named, byId);
  let bodyText: string | undefined;
  if (op.body.mode === "input") bodyText = JSON.stringify(input);
  else if (op.body.mode === "json") bodyText = JSON.stringify(fillJson(op.body.value, input, named, byId));
  if (bodyText !== undefined && Buffer.byteLength(bodyText) > 256_000) bad("le corps dépasse 256 Ko.");
  if (op.method !== "GET") assertRequiredWriteFields(bodyText, op.requiredFields);
  return { op, url, bodyText };
}
/** A write changes something in the service; only GET is a read. */
export const isWriteRequest = (r: { op: HttpOperation }) => r.op.method !== "GET";

/** One HTTP block: the call, its retries, and its output. `signal` is the run's deadline. */
export async function runHttpBlock(ownerId: string, rawOp: unknown, input: Json, signal?: AbortSignal, fetcher: typeof guardedFetch = guardedFetch): Promise<HttpResult> {
  return sendRequest(ownerId, resolveRequest(rawOp, input), signal, fetcher);
}
/** Sends an already resolved request (the key is added here, only for its own host). */
export async function sendRequest(ownerId: string, resolved: ResolvedRequest, signal?: AbortSignal, fetcher: typeof guardedFetch = guardedFetch): Promise<HttpResult> {
  const { op, url, bodyText: body } = resolved;
  if (op.pagination) bad("utilise le parcours de pagination du workflow.");
  if (op.method !== "GET") assertRequiredWriteFields(body, parseRequiredFields(op.requiredFields));
  const headers = new Headers({ ...op.headers, "user-agent": "Sklubot-Workflow/1" });
  const secrets: string[] = [];
  let sendUrl = url;
  if (op.credentialId) {
    const cred = workflowCredentials.secret(ownerId, op.credentialId);
    if (!cred) bad("la clé enregistrée a disparu ou ne peut pas être ouverte.");
    if (new URL(url).hostname.toLowerCase() !== cred!.host) bad(`la clé enregistrée sert pour ${cred!.host}, pas pour cette adresse.`);
    if (cred!.location === "query") {
      // Clé dans l'adresse : ajoutée ici seulement, jamais écrite dans le brouillon ; masquée sous ses deux formes (brute et encodée).
      const u = new URL(url); u.searchParams.set(cred!.header, cred!.value); sendUrl = u.toString();
      secrets.push(cred!.value, encodeURIComponent(cred!.value), sendUrl);
    } else {
      headers.set(cred!.header, cred!.value);
      secrets.push(cred!.value, cred!.value.split(" ").pop() ?? "", ...(cred!.also ?? []));
    }
  }
  if (body !== undefined) headers.set("content-type", "application/json");

  const attempts: HttpAttempt[] = [];
  let last: { status: number; contentType: string; text: string } | null = null;
  let lastError: string | null = null;
  let uncertain = false;
  for (let n = 0; n <= op.retries; n++) {
    if (signal?.aborted) { lastError = "le temps maximal du workflow est atteint"; break; }
    const started = Date.now();
    const timeout = AbortSignal.timeout(op.timeoutMs);
    const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let wait = op.retryDelayMs * 2 ** n;
    try {
      const res = await fetcher(sendUrl, { method: op.method, headers, body, redirect: "manual", signal: both });
      const textBody = await readCapped(res);
      last = { status: res.status, contentType: res.headers.get("content-type") ?? "", text: textBody };
      lastError = null;
      attempts.push({ attempt: n + 1, status: res.status, ms: Date.now() - started, error: null });
      if (!retryable(res.status)) break;
      // 429: the service refused before doing anything. Any other 5xx on a write: it may have been applied.
      if (!repeatable(op.method) && res.status !== 429) { uncertain = true; lastError = `le service a répondu ${res.status}, ${UNCERTAIN_WRITE}`; break; }
      const after = Number(res.headers.get("retry-after"));
      if (Number.isFinite(after) && after >= 0 && after <= 30) wait = after * 1000;
      lastError = `le service a répondu ${res.status}`;
    } catch (err) {
      const msg = timeout.aborted ? `pas de réponse en ${Math.round(op.timeoutMs / 1000)} s` : signal?.aborted ? "le temps maximal du workflow est atteint" : fetchProblem(err) ?? ((err as Error).message || "l'appel a échoué");
      lastError = msg;
      attempts.push({ attempt: n + 1, status: null, ms: Date.now() - started, error: msg });
      if (signal?.aborted && !neverSent(err)) { uncertain = !repeatable(op.method); if (uncertain) lastError = `${msg}, ${UNCERTAIN_WRITE}`; break; }
      if (!repeatable(op.method) && !neverSent(err)) { uncertain = true; lastError = `${msg}, ${UNCERTAIN_WRITE}`; attempts[attempts.length - 1]!.error = lastError; break; }
      if (signal?.aborted) break;
    }
    if (n < op.retries) await sleep(Math.min(wait, 30_000), signal).catch(() => {});
  }
  let parsed: Json = null;
  if (last) {
    if (/\bjson\b/i.test(last.contentType)) { try { parsed = boundedJson(JSON.parse(last.text)); } catch { parsed = last.text.slice(0, 200_000); } }
    else parsed = last.text.slice(0, 200_000);
  }
  const ok = !!last && last.status >= 200 && last.status < 300;
  const output: Json = last ? { status: last.status, ok, contentType: last.contentType.slice(0, 120), body: parsed } : { status: null, ok: false, contentType: "", body: null };
  const failed = ok ? null : (lastError ?? (last ? `le service a répondu ${last.status}` : "l'appel a échoué"));
  // « Continue on failure » never hides an uncertain write: the run stops and says so.
  return { output, attempts, failed: failed && op.continueOnFail && !uncertain ? null : failed, secrets: secrets.filter((s) => s.length >= 4), uncertain };
}

/** Only the direct runner supplies the shared per-page call budget. No credentials in cursors or receipts. */
export async function sendPaginatedRead(ownerId: string, resolved: ResolvedRequest, record: (out: HttpResult) => void, beforePage: () => void, signal?: AbortSignal, fetcher: typeof guardedFetch = guardedFetch): Promise<Json> {
  const { pagination, ...op } = resolved.op;
  if (!pagination || op.method !== "GET" || op.continueOnFail || resolved.bodyText !== undefined) return bad("pagination non autorisée.");
  if (op.credentialId) {
    const credential = workflowCredentials.secret(ownerId, op.credentialId);
    if (!credential) return bad("la clé enregistrée a disparu ou ne peut pas être ouverte.");
    if (credential.location === "query" && credential.header.toLowerCase() === pagination.cursorParam.toLowerCase()) return bad("le curseur ne peut pas remplacer la clé enregistrée.");
  }
  return collectHttpPages(resolved.url, pagination, async url => {
    beforePage();
    const out = await sendRequest(ownerId, { ...resolved, url, op }, signal, fetcher);
    record(out);
    return out;
  }, signal);
}
