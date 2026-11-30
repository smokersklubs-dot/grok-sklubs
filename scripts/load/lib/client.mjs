// HTTP and server-sent-events client for the load suite: plain node:http, no dependency.
// One `User` = one person in a browser: a session cookie, a distinct client address (X-Forwarded-For, read by the
// server only with TRUST_PROXY=1, as behind the production reverse proxy) and, when opened, the same event stream the
// web app uses (GET /api/events, web/src/events.ts).
import http from "node:http";

const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });

/** One HTTP request. Resolves { status, headers, body (Buffer), ms }; never rejects (network errors give status 0). */
export function request(base, method, path, { headers = {}, json, body, timeoutMs = 120_000 } = {}) {
  const url = new URL(path, base);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname)) throw new Error(`load: refusing to send to ${url.hostname} (local servers only)`);
  const payload = json !== undefined ? Buffer.from(JSON.stringify(json)) : body;
  const h = { ...headers };
  if (json !== undefined) h["content-type"] = "application/json";
  if (payload) h["content-length"] = String(payload.length);
  const t0 = performance.now();
  return new Promise((resolve) => {
    const req = http.request(url, { method, headers: h, agent, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: performance.now() - t0 }));
      res.on("error", (e) => resolve({ status: 0, error: e.message, body: Buffer.alloc(0), ms: performance.now() - t0 }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) => resolve({ status: 0, error: e.message, body: Buffer.alloc(0), ms: performance.now() - t0 }));
    if (payload) req.write(payload);
    req.end();
  });
}

export const jsonOf = (r) => { try { return JSON.parse(r.body.toString("utf8")); } catch { return null; } };
const errText = (r) => (r.status === 0 ? `network: ${r.error}` : `HTTP ${r.status}: ${(jsonOf(r)?.error ?? r.body.toString("utf8")).toString().slice(0, 120)}`);

/** Every bot this run made or used: its Linux computer and home volume (if any) are removed at the end (run.mjs). */
export const runBots = new Set();

let ipCounter = 0;
/** A distinct private client address per simulated person (10.x.y.z). */
export function nextIp() { ipCounter++; return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255 || 1}`; }

export class User {
  constructor(base, { email, password = "load-test-password-1", rec } = {}) {
    this.base = base; this.email = email; this.password = password; this.rec = rec;
    this.ip = nextIp(); this.cookie = ""; this.botId = null; this.streams = [];
    this.listeners = new Set();
  }
  headers(extra = {}) { return { "x-forwarded-for": this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...extra }; }
  keepCookie(r) {
    const set = r.headers?.["set-cookie"];
    if (!set) return;
    const jar = new Map(this.cookie ? this.cookie.split("; ").map((kv) => [kv.split("=")[0], kv]) : []);
    for (const line of set) { const kv = line.split(";")[0]; jar.set(kv.split("=")[0], kv); }
    this.cookie = [...jar.values()].join("; ");
  }
  /** A request recorded under `action`; ok when 2xx. Returns the response, with `.data` = parsed JSON. */
  async call(action, method, path, opts = {}) {
    let r = await request(this.base, method, path, { ...opts, headers: this.headers(opts.headers) });
    // A kept-alive connection the server closed just as it was reused (ECONNRESET / socket hang up): browsers send an
    // idempotent request again on a new connection; so do we (a chat message carries its send key, so it is safe too).
    if (r.status === 0 && /ECONNRESET|socket hang up/.test(r.error ?? "") && (method !== "POST" || opts.retrySafe)) {
      this.rec?.fail("connection_reset_retried", r.error);
      r = await request(this.base, method, path, { ...opts, headers: this.headers(opts.headers) });
    }
    this.keepCookie(r);
    r.data = jsonOf(r);
    if (r.data?.bot?.id) runBots.add(r.data.bot.id);
    r.ok = r.status >= 200 && r.status < 300;
    if (this.rec && action) { if (r.ok) this.rec.time(action, r.ms); else this.rec.fail(action, errText(r)); }
    return r;
  }
  async signup() {
    const r = await this.call("signup", "POST", "/api/auth/signup", { json: { email: this.email, password: this.password, locale: "fr" } });
    if (!r.ok) throw new Error(`signup ${this.email}: ${errText(r)}`);
    return r;
  }
  async login() {
    this.cookie = "";
    const r = await this.call("login", "POST", "/api/auth/login", { json: { email: this.email, password: this.password } });
    if (!r.ok) throw new Error(`login ${this.email}: ${errText(r)}`);
    return r;
  }
  async firstBot() {
    const r = await this.call("bots_list", "GET", "/api/bots");
    if (!r.ok) throw new Error(`bots ${this.email}: ${errText(r)}`);
    this.botId = r.data.bots.find((b) => b.primary)?.id ?? r.data.bots[0]?.id;
    for (const b of r.data.bots) runBots.add(b.id);
    return this.botId;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Opens one event stream (one browser tab). Resolves once the server's "hello" arrives. */
  openEvents({ record = true } = {}) {
    const url = new URL("/api/events", this.base);
    const t0 = performance.now();
    return new Promise((resolve) => {
      let buf = "";
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const req = http.request(url, { method: "GET", headers: this.headers({ accept: "text/event-stream" }) }, (res) => {
        if (res.statusCode !== 200) { if (record) this.rec?.fail("sse_connect", `HTTP ${res.statusCode}`); res.resume(); finish(null); return; }
        const stream = { req, res, events: 0, closed: false, openedAt: Date.now() };
        this.streams.push(stream);
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          buf += chunk;
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
            if (!data) continue;
            let ev; try { ev = JSON.parse(data); } catch { continue; }
            stream.events++;
            const at = Date.now();
            if (ev.type === "hello") { if (record) this.rec?.time("sse_connect", performance.now() - t0); finish(stream); }
            for (const fn of this.listeners) fn(ev, at);
          }
        });
        res.on("close", () => { stream.closed = true; finish(null); });
        res.on("error", () => { stream.closed = true; });
      });
      req.on("error", (e) => { if (record) this.rec?.fail("sse_connect", e.message); finish(null); });
      req.end();
    });
  }
  closeEvents() { for (const s of this.streams) { s.closed = true; s.req.destroy(); } this.streams = []; }

  /**
   * Sends one chat message and follows the answer through the event stream (needs openEvents first).
   * Records: chat_send (POST), chat_first_text (send → first streamed words), chat_done (send → bot idle again),
   * sse_lag (server row time → event received). Approval cards are answered "allow" (as the person would).
   */
  async chat(text, { timeoutMs = 180_000, action = "chat", botId = this.botId } = {}) {
    const t0 = performance.now();
    let firstText = null, started = false, sentSeq = null;
    let resolveDone;
    const done = new Promise((r) => { resolveDone = r; });
    const timer = setTimeout(() => resolveDone("timeout"), timeoutMs);
    const off = this.on((ev, at) => {
      if (ev.botId !== botId) return;
      if (ev.type === "rows") for (const row of ev.rows) {
        if (row.rev === 1 && row.createdAt) this.rec?.time("sse_lag", Math.max(0, at - row.createdAt));
        const b = row.body;
        if (sentSeq !== null && row.seq > sentSeq && b?.kind === "message" && b.role === "assistant" && b.text && firstText === null) firstText = performance.now() - t0;
        if (b?.kind === "card" && b.card?.type === "approval" && b.card.status === "pending") void this.call("approval", "POST", `/api/approvals/${b.card.approvalId}`, { json: { decision: "allow" } });
        if (b?.kind === "notice" && b.tone === "error") this.lastNotice = b.text;
        if (b?.kind === "notice" && b.action?.reason === "busy") this.sawBusy = (this.sawBusy ?? 0) + 1;
      }
      if (ev.type === "live" && (!ev.live.thread)) {
        if (ev.live.running) started = true;
        else if (started && sentSeq !== null) resolveDone("done");
      }
    });
    const clientKey = `load-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const r = await this.call(`${action}_send`, "POST", `/api/bots/${botId}/messages`, { json: { text, clientKey }, retrySafe: true });
    if (!r.ok) { clearTimeout(timer); off(); return { ok: false, why: "send" }; }
    sentSeq = r.data?.row?.seq ?? 0;
    const how = await done;
    clearTimeout(timer); off();
    if (how === "timeout") { this.rec?.fail(`${action}_done`, "no answer before the time limit"); return { ok: false, why: "timeout" }; }
    const total = performance.now() - t0;
    if (firstText !== null) this.rec?.time(`${action}_first_text`, firstText); else this.rec?.fail(`${action}_first_text`, "the turn ended without text");
    this.rec?.time(`${action}_done`, total);
    return { ok: true, firstText, total };
  }
}
