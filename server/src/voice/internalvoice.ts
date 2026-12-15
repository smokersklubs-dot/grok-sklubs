import { createHash, randomBytes } from "node:crypto";
import { guardedFetch } from "../net.js";
import { audioBytes, collectAudio } from "./pcmstream.js";

/** Private transport shared by the internal engines; never send an operator key to a user-supplied URL. */
export interface InternalVoiceEndpoint { url: string; trusted: boolean; key: string }
export const MAX_VOICE_REFERENCE_BYTES = 10 * 1024 * 1024;
export const MAX_VOICE_FORM_BYTES = MAX_VOICE_REFERENCE_BYTES + 32 * 1024;
export const VOICE_CLONE_ID = /^[a-f0-9]{16}$/;
export const voiceOwnerTag = (userId: string) => {
  if (!userId.trim()) throw new Error("Voice owner is required");
  return `u-${createHash("sha256").update(userId).digest("hex").slice(0, 32)}`;
};
export const validVoiceOwner = (owner: string) => /^u-[a-f0-9]{32}$/.test(owner);
export const voiceSignal = (signal?: AbortSignal, timeout = 60_000) => signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);

export async function voiceRequest(e: InternalVoiceEndpoint, path: string, init: RequestInit = {}): Promise<Response> {
  if (!e.key || e.key.length < 32) throw new Error("Internal voice authentication is not configured");
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${e.key}`);
  const res = await (e.trusted ? fetch : guardedFetch)(`${e.url}${path}`, { ...init, headers, redirect: "error" });
  if (!res.ok) {
    void res.body?.cancel().catch(() => undefined);
    throw new Error(`Internal voice service answered ${res.status}`);
  }
  return res;
}
export async function boundedVoiceJson(res: Response, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of audioBytes(res.body, signal, 256 * 1024)) chunks.push(Buffer.from(chunk));
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Invalid voice service response");
  return value as Record<string, unknown>;
}
export async function voiceWav(res: Response, signal?: AbortSignal): Promise<Buffer> {
  const wav = await collectAudio(res.body, signal);
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE" || wav.readUInt32LE(4) + 8 !== wav.length) throw new Error("Internal voice returned an incomplete WAV");
  return wav;
}
export interface InternalCloneInput { audio: Buffer; filename: string; name: string; owner: string; text: string; consent: boolean }
export interface InternalClone { id: string; name: string }
export async function createInternalClone(e: InternalVoiceEndpoint, o: InternalCloneInput): Promise<InternalClone> {
  if (!validVoiceOwner(o.owner) || o.consent !== true || !o.text.trim() || o.text.length > 2000) throw new Error("A voice owner, consent and reference transcript are required");
  if (!o.audio.length || o.audio.length > MAX_VOICE_REFERENCE_BYTES) throw new Error("Voice reference exceeds the 10 MiB limit");
  const boundary = `----voice${randomBytes(24).toString("hex")}`;
  const field = (name: string, value: string) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const body = Buffer.concat([
    field("name", o.name.slice(0, 120)), field("owner", o.owner), field("text", o.text.trim()), field("consent", "true"),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="reference.audio"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    o.audio, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const signal = voiceSignal(undefined, 120_000);
  const res = await voiceRequest(e, "/v1/voices/clone", { method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: new Uint8Array(body), signal });
  const j = await boundedVoiceJson(res, signal);
  if (typeof j.id !== "string" || !VOICE_CLONE_ID.test(j.id)) throw new Error("Invalid clone response");
  return { id: j.id, name: typeof j.name === "string" && j.name.trim() ? j.name.trim().slice(0, 120) : o.name.slice(0, 120) };
}
export async function deleteInternalClone(e: InternalVoiceEndpoint, id: string, owner: string): Promise<void> {
  if (!VOICE_CLONE_ID.test(id) || !validVoiceOwner(owner)) throw new Error("Invalid clone owner or id");
  const res = await voiceRequest(e, `/v1/voices/clone/${id}?owner=${encodeURIComponent(owner)}`, { method: "DELETE", signal: voiceSignal(undefined, 15_000) });
  await res.body?.cancel();
}
/** Bound the stream before multipart decoding, including absent/forged Content-Length. */
export async function boundedVoiceForm(req: Request): Promise<FormData> {
  const length = req.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_VOICE_FORM_BYTES)) throw new Error("Reference upload exceeds the 10 MiB limit");
  const chunks: Buffer[] = [];
  const signal = voiceSignal(req.signal, 30_000);
  for await (const chunk of audioBytes(req.body, signal, MAX_VOICE_FORM_BYTES)) chunks.push(Buffer.from(chunk));
  return new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
}
