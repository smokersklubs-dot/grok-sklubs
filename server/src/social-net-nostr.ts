/**
 * Social Studio — Nostr (NIP-01 text notes, NIP-09 deletion, NIP-19 keys), signed with BIP-340 Schnorr on secp256k1.
 *  - https://github.com/nostr-protocol/nips/blob/master/01.md   https://github.com/bitcoin/bips/blob/master/bip-0340.mediawiki
 * The signature is computed here with BigInt arithmetic (no dependency); it is checked against BIP-340's official test
 * vectors (server/test/social-nostr.test.ts). A note's id is the hash of its content and its time: the publisher gives
 * a fixed time per delivery, so a retry sends the very same event and relays keep one (idempotent).
 */
import { createHash, randomBytes } from "node:crypto";
import WebSocket from "ws";
import { ProviderError, type NetworkModule } from "./social-types.js";

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G: Pt = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
type Pt = [bigint, bigint] | null;
const mod = (a: bigint, m = P) => ((a % m) + m) % m;
function pow(b: bigint, e: bigint, m: bigint) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
const inv = (a: bigint) => pow(a, P - 2n, P);
function add(a: Pt, b: Pt): Pt {
  if (!a) return b; if (!b) return a;
  if (a[0] === b[0] && a[1] !== b[1]) return null;
  const l = a[0] === b[0] ? mod(3n * a[0] * a[0] * inv(2n * a[1])) : mod((b[1] - a[1]) * inv(b[0] - a[0]));
  const x = mod(l * l - a[0] - b[0]);
  return [x, mod(l * (a[0] - x) - a[1])];
}
function mul(p: Pt, k: bigint): Pt { let r: Pt = null; while (k > 0n) { if (k & 1n) r = add(r, p); p = add(p, p); k >>= 1n; } return r; }
const big = (b: Buffer) => BigInt("0x" + (b.toString("hex") || "0"));
const buf32 = (n: bigint) => Buffer.from(n.toString(16).padStart(64, "0"), "hex");
const tagged = (tag: string, ...parts: Buffer[]) => { const t = createHash("sha256").update(tag).digest(); return createHash("sha256").update(Buffer.concat([t, t, ...parts])).digest(); };

export function schnorrPublicKey(sk: Buffer): Buffer {
  const d = big(sk);
  if (d <= 0n || d >= N) throw new ProviderError("Invalid Nostr private key.", 400, false, "config");
  return buf32(mul(G, d)![0]);
}
export function schnorrSign(msg: Buffer, sk: Buffer, aux: Buffer = randomBytes(32)): Buffer {
  const d0 = big(sk);
  if (d0 <= 0n || d0 >= N) throw new ProviderError("Invalid Nostr private key.", 400, false, "config");
  const Pp = mul(G, d0)!;
  const d = Pp[1] % 2n === 0n ? d0 : N - d0;
  const t = buf32(d ^ big(tagged("BIP0340/aux", aux)));
  const k0 = mod(big(tagged("BIP0340/nonce", t, buf32(Pp[0]), msg)), N);
  if (k0 === 0n) throw new Error("BIP-340: k is zero.");
  const R = mul(G, k0)!;
  const k = R[1] % 2n === 0n ? k0 : N - k0;
  const e = mod(big(tagged("BIP0340/challenge", buf32(R[0]), buf32(Pp[0]), msg)), N);
  return Buffer.concat([buf32(R[0]), buf32(mod(k + e * d, N))]);
}
export function schnorrVerify(msg: Buffer, pub: Buffer, sig: Buffer): boolean {
  const x = big(pub); if (x >= P) return false;
  const y0 = pow(mod(x * x * x + 7n), (P + 1n) / 4n, P);
  if (mod(y0 * y0) !== mod(x * x * x + 7n)) return false;
  const Pp: Pt = [x, y0 % 2n === 0n ? y0 : P - y0];
  const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32));
  if (r >= P || s >= N) return false;
  const e = mod(big(tagged("BIP0340/challenge", sig.subarray(0, 32), pub, msg)), N);
  const R = add(mul(G, s), mul(Pp, N - e));
  return !!R && R[1] % 2n === 0n && R[0] === r;
}

// NIP-19 bech32 (nsec / npub).
const CS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(v: number[]) { const g = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let c = 1; for (const x of v) { const b = c >> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >> i) & 1) c ^= g[i]; } return c; }
const hrpx = (h: string) => [...[...h].map((c) => c.charCodeAt(0) >> 5), 0, ...[...h].map((c) => c.charCodeAt(0) & 31)];
function convert(data: number[], from: number, to: number, pad: boolean) { let acc = 0, bits = 0; const out: number[] = []; const max = (1 << to) - 1; for (const v of data) { acc = (acc << from) | v; bits += from; while (bits >= to) { bits -= to; out.push((acc >> bits) & max); } } if (pad && bits > 0) out.push((acc << (to - bits)) & max); return out; }
export function bech32Encode(hrp: string, bytes: Buffer): string {
  const data = convert([...bytes], 8, 5, true);
  const c = polymod([...hrpx(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  return hrp + "1" + [...data, ...[0, 1, 2, 3, 4, 5].map((i) => (c >> (5 * (5 - i))) & 31)].map((d) => CS[d]).join("");
}
export function bech32Decode(s: string): { hrp: string; bytes: Buffer } {
  const str = s.toLowerCase(), at = str.lastIndexOf("1");
  const hrp = str.slice(0, at), data = [...str.slice(at + 1)].map((c) => CS.indexOf(c));
  if (at < 1 || data.some((d) => d < 0) || polymod([...hrpx(hrp), ...data]) !== 1) throw new ProviderError("Invalid bech32 key.", 400, false, "config");
  return { hrp, bytes: Buffer.from(convert(data.slice(0, -6), 5, 8, false)) };
}
export function secretKey(input: string): Buffer {
  const s = input.trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, "hex");
  const d = bech32Decode(s);
  if (d.hrp !== "nsec" || d.bytes.length !== 32) throw new ProviderError("Give an nsec1… key or 64 hex characters.", 400, false, "config");
  return d.bytes;
}

export interface NostrEvent { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }
export function signEvent(sk: Buffer, kind: number, content: string, tags: string[][], createdAt: number): NostrEvent {
  const pubkey = schnorrPublicKey(sk).toString("hex");
  const id = createHash("sha256").update(JSON.stringify([0, pubkey, createdAt, kind, tags, content])).digest();
  return { id: id.toString("hex"), pubkey, created_at: createdAt, kind, tags, content, sig: schnorrSign(id, sk).toString("hex") };
}

/** Sends one message to a relay and waits for its answer (OK for EVENT, EOSE for REQ). Tests replace it. */
export const nostrRelay = {
  send(relay: string, msg: unknown[], timeoutMs = 10_000): Promise<unknown[][]> {
    return new Promise((resolve, reject) => {
      const u = new URL(relay);
      if (u.protocol !== "wss:" || /^(localhost|127\.|10\.|192\.168\.|\[)/.test(u.hostname)) { reject(new ProviderError(`Relay refused: ${relay}`, 400, false, "config")); return; }
      const ws = new WebSocket(relay, { handshakeTimeout: timeoutMs });
      const got: unknown[][] = [];
      const timer = setTimeout(() => { ws.terminate(); resolve(got); }, timeoutMs);
      ws.on("open", () => ws.send(JSON.stringify(msg)));
      ws.on("message", (raw) => {
        try { const m = JSON.parse(String(raw)); got.push(m); if (m[0] === "OK" || m[0] === "EOSE" || m[0] === "CLOSED") { clearTimeout(timer); ws.close(); resolve(got); } } catch { /* ignore */ }
      });
      ws.on("error", (e) => { clearTimeout(timer); reject(e); });
    });
  },
};
const relaysOf = (creds: Record<string, string>) => (creds.relays || "wss://relay.damus.io,wss://nos.lol").split(/[\s,]+/).filter(Boolean).slice(0, 8);
async function broadcast(creds: Record<string, string>, ev: NostrEvent): Promise<number> {
  let accepted = 0;
  await Promise.all(relaysOf(creds).map(async (r) => {
    try { const ans = await nostrRelay.send(r, ["EVENT", ev]); if (ans.some((m) => m[0] === "OK" && m[1] === ev.id && (m[2] === true || /duplicate/i.test(String(m[3]))))) accepted++; } catch { /* one relay down is fine */ }
  }));
  return accepted;
}

export const nostr: NetworkModule = {
  id: "nostr", label: "Nostr", auth: "keypair", idempotentRetry: true,
  api: { base: "wss://<relais>", version: "NIP-01, NIP-09, NIP-19", docs: ["https://github.com/nostr-protocol/nips/blob/master/01.md", "https://github.com/nostr-protocol/nips/blob/master/09.md"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: false, delete: true, metrics: false,
    maxChars: 8000, counting: "chars", maxMedia: 4,
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp"], maxBytes: 50 * 1_048_576 },
    videoSpec: { formats: ["mp4", "webm"], maxBytes: 500 * 1_048_576 },
  },
  appFields: [],
  connectFields: [
    { key: "secretKey", secret: true, required: true, kind: "password", placeholder: "nsec1…" },
    { key: "relays", secret: false, required: false, kind: "textarea", placeholder: "wss://relay.damus.io, wss://nos.lol" },
  ],
  async identify(_http, creds) {
    const pub = schnorrPublicKey(secretKey(creds.secretKey));
    const npub = bech32Encode("npub", pub);
    return [{ externalId: pub.toString("hex"), handle: npub.slice(0, 16) + "…", displayName: npub, creds: { secretKey: creds.secretKey, relays: relaysOf(creds).join(",") }, scopes: ["signature locale"], expiresAt: null }];
  },
  async publish(_http, acct, post) {
    const urls = post.media.map((m) => m.url);
    const content = [post.text, post.link && !post.text.includes(post.link) ? post.link : "", ...urls].filter(Boolean).join("\n");
    const tags = post.media.map((m) => ["imeta", `url ${m.url}`, `m ${m.mime}`, ...(m.alt ? [`alt ${m.alt}`] : [])]);
    const ev = signEvent(secretKey(acct.creds.secretKey), 1, content, tags, Math.floor((post.stableTime ?? Date.now()) / 1000));
    if (!(await broadcast(acct.creds, ev))) throw new ProviderError("No relay accepted the note.", 503, true, "relay");
    return { externalId: ev.id, url: `https://njump.me/${ev.id}`, status: "published" };
  },
  async status(_http, acct, id) {
    for (const r of relaysOf(acct.creds)) {
      try { const ans = await nostrRelay.send(r, ["REQ", "s", { ids: [id] }]); if (ans.some((m) => m[0] === "EVENT")) return { status: "published", url: `https://njump.me/${id}` }; } catch { /* next relay */ }
    }
    return { status: "unknown" };
  },
  async remove(_http, acct, id) {
    const ev = signEvent(secretKey(acct.creds.secretKey), 5, "", [["e", id]], Math.floor(Date.now() / 1000));
    if (!(await broadcast(acct.creds, ev))) throw new ProviderError("No relay accepted the deletion.", 503, true, "relay");
  },
};
