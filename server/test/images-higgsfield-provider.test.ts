import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Every test file that loads server code sets DATA_DIR first (repo guard).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-higgsfield-provider-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

// Higgsfield image provider (higgsfield.ts + images.ts "higgsfield" kind): opt-in only, server-level
// API key id/secret + model endpoint path. Provider selection reads the environment at call time.
const KEYS = ["IMAGE_PROVIDERS", "HIGGSFIELD_API_KEY_ID", "HIGGSFIELD_API_KEY_SECRET", "HIGGSFIELD_API_KEY", "HIGGSFIELD_IMAGE_MODEL", "HIGGSFIELD_BASE_URL", "HF_API_KEY_ID", "HF_API_KEY_SECRET", "HF_KEY"] as const;
const { imageServices } = await import("../src/images.js");
const { higgsfieldRun } = await import("../src/higgsfield.js");

function withEnv(patch: Record<string, string | undefined>, fn: () => void): void {
  const saved = new Map(KEYS.map((k) => [k, process.env[k]] as const));
  try {
    for (const k of KEYS) delete process.env[k];
    for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fn();
  } finally {
    for (const k of KEYS) { const v = saved.get(k); if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test("higgsfield image provider is off unless keys, model and IMAGE_PROVIDERS are all set", () => {
  withEnv({ IMAGE_PROVIDERS: "higgsfield" }, () => {
    assert.equal(imageServices().some((s) => s.kind === "higgsfield"), false, "providers alone do not enable it");
  });
  withEnv({ IMAGE_PROVIDERS: "higgsfield", HIGGSFIELD_API_KEY_ID: "id1", HIGGSFIELD_API_KEY_SECRET: "sec1" }, () => {
    assert.equal(imageServices().some((s) => s.kind === "higgsfield"), false, "no model path: still off");
  });
  withEnv({ IMAGE_PROVIDERS: "higgsfield", HIGGSFIELD_API_KEY_ID: "id1", HIGGSFIELD_API_KEY_SECRET: "sec1", HIGGSFIELD_IMAGE_MODEL: "/higgsfield-ai/soul/v2/standard" }, () => {
    const svcs = imageServices();
    assert.equal(svcs.length, 1);
    assert.equal(svcs[0].kind, "higgsfield");
    assert.equal(svcs[0].model, "higgsfield-ai/soul/v2/standard");
    assert.equal(svcs[0].apiKey, "id1:sec1");
    assert.equal(svcs[0].baseUrl, "https://api.higgsfield.ai");
  });
  withEnv({ IMAGE_PROVIDERS: "higgsfield", HF_KEY: "id2:sec2", HIGGSFIELD_IMAGE_MODEL: "nano_banana_3/text-to-image" }, () => {
    const svcs = imageServices();
    assert.equal(svcs[0]?.kind, "higgsfield");
    assert.equal(svcs[0]?.apiKey, "id2:sec2");
  });
});

test("higgsfieldRun submits with Key auth + idempotency, then polls our own status URL", async () => {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  let polls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers ?? {}, body: init?.body });
    if (init?.method === "POST") return { ok: true, status: 200, json: async () => ({ status: "queued", request_id: "req_test123" }) } as Response;
    polls += 1;
    if (polls === 1) return { ok: true, status: 200, json: async () => ({ status: "in_progress", request_id: "req_test123" }) } as Response;
    return { ok: true, status: 200, json: async () => ({ status: "completed", request_id: "req_test123", images: [{ url: "https://cdn.example.test/out.png" }] }) } as Response;
  }) as typeof fetch;
  try {
    const got = await higgsfieldRun({ key: "id1:sec1", baseUrl: "https://api.higgsfield.ai", model: "nano_banana_3/text-to-image", prompt: "a red cube" });
    assert.deepEqual(got.urls, ["https://cdn.example.test/out.png"]);
    assert.equal(got.costUsd, null);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls[0].url, "https://api.higgsfield.ai/nano_banana_3/text-to-image");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers["authorization"] ?? calls[0].headers["Authorization"], "Key id1:sec1");
  assert.ok(calls[0].headers["idempotency-key"] || calls[0].headers["Idempotency-Key"], "idempotency key sent");
  assert.match(calls[0].body ?? "", /a red cube/);
  assert.equal(calls[1].url, "https://api.higgsfield.ai/requests/req_test123/status");
});
