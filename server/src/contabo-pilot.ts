import { createHash } from "node:crypto";
import { request, type ClientRequest, type IncomingMessage } from "node:http";
import { performance } from "node:perf_hooks";

/** `host`: the gateway's private name on the dedicated test network (default loopback). Never a URL or address list. */
export type PilotConfig = { port: number; token: string; timeoutMs: number; host?: string };
const HOST_RE = /^(127\.0\.0\.1|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;

const ERROR_STATUS = {
  pilot_not_configured: 503,
  pilot_configuration_invalid: 503,
  gateway_unauthorized: 502,
  gateway_busy: 429,
  gateway_timeout: 504,
  gateway_unavailable: 503,
  gateway_response_invalid: 502,
  probe_cancelled: 499,
} as const;
type ErrorCode = keyof typeof ERROR_STATUS;

/** Only constant public reasons: never retain an upstream body, URL, token or cause. */
export class ContaboPilotError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode) {
    const safeCode = Object.hasOwn(ERROR_STATUS, code) ? code : "gateway_response_invalid";
    super(safeCode);
    this.name = "ContaboPilotError";
    this.code = safeCode;
    this.status = ERROR_STATUS[safeCode];
  }
}

const MAX_JSON_BYTES = 1024 * 1024;
export const invalidResponse = () => new ContaboPilotError("gateway_response_invalid");
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const integerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

function configNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (!value || /[^0-9]/.test(value) || !integerIn(Number(value), min, max)) {
    throw new ContaboPilotError("pilot_configuration_invalid");
  }
  return Number(value);
}

export function validateConfig(config: PilotConfig): PilotConfig {
  // Copy primitives once: a caller cannot change the destination between the two requests.
  if (!isRecord(config)) throw new ContaboPilotError("pilot_configuration_invalid");
  const { port, token, timeoutMs } = config;
  const host = config.host ?? "127.0.0.1";
  if (typeof host !== "string" || !HOST_RE.test(host) || !integerIn(port, 1, 65535) || !integerIn(timeoutMs, 1000, 21600000) ||
      typeof token !== "string" || token.length < 32 || token.length > 512 || /[^!-~]/.test(token)) {
    throw new ContaboPilotError("pilot_configuration_invalid");
  }
  return { port, token, timeoutMs, host };
}

/** Read the supplied environment only; no dotenv, disk, history or provider lookup. */
export function readContaboPilotConfig(env: Record<string, string | undefined> = process.env): PilotConfig {
  const token = env.CONTABO_PILOT_TOKEN;
  if (token === undefined || token === "") throw new ContaboPilotError("pilot_not_configured");
  return validateConfig({
    token,
    port: configNumber(env.CONTABO_PILOT_PORT, 18080, 1, 65535),
    ...(env.CONTABO_PILOT_HOST === undefined ? {} : { host: env.CONTABO_PILOT_HOST }),
    timeoutMs: configNumber(env.CONTABO_PILOT_TIMEOUT_MS, 120000, 1000, 21600000),
  });
}

export function statusError(status: number | undefined): ContaboPilotError {
  if (status === 401 || status === 403) return new ContaboPilotError("gateway_unauthorized");
  if (status === 429) return new ContaboPilotError("gateway_busy");
  if (status === 504) return new ContaboPilotError("gateway_timeout");
  if (status === 502 || status === 503) return new ContaboPilotError("gateway_unavailable");
  return invalidResponse();
}

/** Core HTTP, fixed paths and an isolated connection: no redirects or environment proxy. */
export function requestJson(
  config: PilotConfig,
  path: "/v1/models" | "/v1/chat/completions" | "/healthz",
  signal: AbortSignal,
  abortError: () => ContaboPilotError,
  payload?: string,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let receivedResponse = false;
    let req: ClientRequest | undefined;
    let res: IncomingMessage | undefined;
    const fail = (error: ContaboPilotError) => {
      if (settled) return;
      settled = true;
      reject(error);
      res?.destroy();
      req?.destroy();
    };
    if (signal.aborted) { fail(abortError()); return; }
    try {
      req = request({
        hostname: config.host ?? "127.0.0.1",
        port: config.port,
        path,
        method: payload === undefined ? "GET" : "POST",
        agent: false,
        signal,
        maxHeaderSize: 16384,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${config.token}`,
          ...(payload === undefined ? {} : {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          }),
        },
      }, (response) => {
        res = response;
        receivedResponse = true;
        res.on("error", () => fail(signal.aborted ? abortError() : invalidResponse()));
        res.on("aborted", () => fail(signal.aborted ? abortError() : invalidResponse()));
        if (res.statusCode !== 200) { fail(statusError(res.statusCode)); return; }
        const media = res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
        const encoding = res.headers["content-encoding"];
        if (media !== "application/json" || (encoding !== undefined && encoding !== "identity")) {
          fail(invalidResponse()); return;
        }
        const declared = res.headers["content-length"];
        const expected = declared === undefined ? undefined : Number(declared);
        if (declared !== undefined && (!declared || /[^0-9]/.test(declared) ||
            !integerIn(expected, 0, MAX_JSON_BYTES))) { fail(invalidResponse()); return; }
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          bytes += chunk.length;
          if (bytes > MAX_JSON_BYTES) { fail(invalidResponse()); return; }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (settled) return;
          if (signal.aborted) { fail(abortError()); return; }
          if (!response.complete || (expected !== undefined && expected !== bytes)) {
            fail(invalidResponse()); return;
          }
          try {
            const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes));
            const value: unknown = JSON.parse(text, (_key, item: unknown) => {
              if (typeof item === "number" && !Number.isFinite(item)) throw invalidResponse();
              return item;
            });
            settled = true;
            resolve(value);
          } catch { fail(invalidResponse()); }
        });
      });
      req.on("error", (error: NodeJS.ErrnoException) => {
        if (signal.aborted) fail(abortError());
        else if (receivedResponse || error.code?.startsWith("HPE_")) fail(invalidResponse());
        else fail(new ContaboPilotError("gateway_unavailable"));
      });
      req.on("upgrade", (_response, socket) => { socket.destroy(); fail(invalidResponse()); });
      req.end(payload);
    } catch { fail(signal.aborted ? abortError() : new ContaboPilotError("gateway_unavailable")); }
  });
}

/** The default model of the private engine (compose.coolify.yaml / models.ini alias). */
export const PILOT_DEFAULT_MODEL = "qwen4-35b-a3b";

/** The model ids the gateway lists (`GET /v1/models`): a router serves several, a single-model engine one. */
export function modelIds(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.data) || value.data.length < 1 || value.data.length > 64) throw invalidResponse();
  const ids = value.data.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim() || item.id.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(item.id)) throw invalidResponse();
    return item.id;
  });
  if (new Set(ids).size !== ids.length) throw invalidResponse();
  return ids;
}

/** The single model of an engine that serves one, or a refusal (a router lists several: use modelIds). */
export function onlyModel(value: unknown): string {
  const ids = modelIds(value);
  if (ids.length !== 1) throw invalidResponse();
  return ids[0];
}

/** Which listed model to use: `preferred` when it is served, else the first one. */
export function chooseModel(ids: string[], preferred: string = PILOT_DEFAULT_MODEL): string {
  return ids.includes(preferred) ? preferred : ids[0];
}

function verifyAnswer(value: unknown, model: string): void {
  if (!isRecord(value) || value.model !== model || !Array.isArray(value.choices) || value.choices.length !== 1) {
    throw invalidResponse();
  }
  const choice: unknown = value.choices[0];
  if (!isRecord(choice) || choice.finish_reason !== "stop" || !isRecord(choice.message)) throw invalidResponse();
  const message = choice.message;
  if (message.role !== "assistant" || typeof message.content !== "string" || message.content.trim() !== "42" ||
      [value, choice, message].some((item) =>
        ["tool_calls", "tool_call", "function_call"].some((key) => item[key] !== undefined && item[key] !== null))) {
    throw invalidResponse();
  }
}

export type PilotProbeResult = {
  case: "arithmetic-v1";
  outcome: "passed";
  answer: "42";
  modelIdSha256: string;
  elapsedMs: number;
  evidenceKind: "live_loopback_probe";
  modelIdentityVerified: false;
  deploymentVerified: false;
  agentMissionVerified: false;
};

/** A synthetic response check only; it neither registers a provider nor verifies model weights. */
export async function probeContaboPilot(config: PilotConfig, signal?: AbortSignal): Promise<PilotProbeResult> {
  const safeConfig = validateConfig(config);
  const started = performance.now();
  const deadline = started + safeConfig.timeoutMs;
  const controller = new AbortController();
  let abortCode: "probe_cancelled" | "gateway_timeout" = "probe_cancelled";
  const stop = (code: typeof abortCode) => {
    if (!controller.signal.aborted) { abortCode = code; controller.abort(); }
  };
  const cancel = () => stop("probe_cancelled");
  const abortError = () => new ContaboPilotError(abortCode);
  const checkDeadline = () => {
    if (performance.now() >= deadline) stop("gateway_timeout");
    if (controller.signal.aborted) throw abortError();
  };
  const timer = setTimeout(() => stop("gateway_timeout"), safeConfig.timeoutMs);
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    checkDeadline();
    const model = chooseModel(modelIds(await requestJson(safeConfig, "/v1/models", controller.signal, abortError)));
    checkDeadline();
    const response = await requestJson(safeConfig, "/v1/chat/completions", controller.signal, abortError, JSON.stringify({
      model,
      messages: [{ role: "user", content: "What is 17 + 25? Reply with only the integer." }],
      max_tokens: 512,
      stream: false,
      temperature: 0,
    }));
    checkDeadline();
    verifyAnswer(response, model);
    return {
      case: "arithmetic-v1",
      outcome: "passed",
      answer: "42",
      modelIdSha256: createHash("sha256").update(model, "utf8").digest("hex"),
      elapsedMs: Math.max(0, Math.round(performance.now() - started)),
      evidenceKind: "live_loopback_probe",
      modelIdentityVerified: false,
      deploymentVerified: false,
      agentMissionVerified: false,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
