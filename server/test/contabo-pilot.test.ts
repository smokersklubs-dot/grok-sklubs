import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type RequestListener, type ServerResponse } from "node:http";
import { test } from "node:test";
import { ContaboPilotError, probeContaboPilot, readContaboPilotConfig, type PilotConfig } from "../src/contabo-pilot.js";

// Every upstream response below is synthetic. These tests are not deployment evidence.
const TOKEN = "synthetic-test-token-never-a-real-credential-123456";
const MODEL = "synthetic-local-model-v1";
const MAX_BYTES = 1024 * 1024;
const models = () => ({ data: [{ id: MODEL }] });
const chat = () => ({ model: MODEL, choices: [{ finish_reason: "stop", message: { role: "assistant", content: "42" } }] });
const json = (res: ServerResponse, value: unknown, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(value));
};

async function fixture(handler: RequestListener) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    port: address.port,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

function config(port: number, timeoutMs = 3000): PilotConfig { return { port, timeoutMs, token: TOKEN }; }

function errorIs(code: string, status: number) {
  return (error: unknown) => {
    assert(error instanceof ContaboPilotError);
    assert.equal(error.code, code);
    assert.equal(error.message, code);
    assert.equal(error.status, status);
    assert.equal("cause" in error, false);
    assert(!JSON.stringify(error).includes(TOKEN));
    assert(!JSON.stringify(error).includes("sensitive-upstream"));
    return true;
  };
}

test("environment defaults, bounds and constant configuration errors", async (t) => {
  assert.deepEqual(readContaboPilotConfig({ CONTABO_PILOT_TOKEN: TOKEN }), { port: 18080, token: TOKEN, timeoutMs: 120000, host: "127.0.0.1" });
  assert.deepEqual(readContaboPilotConfig({ CONTABO_PILOT_TOKEN: "!".repeat(32), CONTABO_PILOT_PORT: "1", CONTABO_PILOT_TIMEOUT_MS: "1000" }), { port: 1, token: "!".repeat(32), timeoutMs: 1000, host: "127.0.0.1" });
  assert.equal(readContaboPilotConfig({ CONTABO_PILOT_TOKEN: "~".repeat(512), CONTABO_PILOT_PORT: "65535", CONTABO_PILOT_TIMEOUT_MS: "900000" }).port, 65535);
  assert.throws(() => readContaboPilotConfig({}), errorIs("pilot_not_configured", 503));
  assert.throws(() => readContaboPilotConfig({ CONTABO_PILOT_TOKEN: "" }), errorIs("pilot_not_configured", 503));
  for (const [label, variable, values] of [
    ["port", "CONTABO_PILOT_PORT", ["", "0", "65536", "-1", "1.5", "1e3", " 18080", "18080\n", "sensitive-upstream"]],
    ["timeout", "CONTABO_PILOT_TIMEOUT_MS", ["", "999", "21600001", "Infinity", "1000\n"]],
    ["token", "CONTABO_PILOT_TOKEN", ["x".repeat(31), "x".repeat(513), TOKEN + "\n", TOKEN + "\r", TOKEN + " ", TOKEN + "\t", TOKEN + "é", TOKEN + "\u007f"]],
  ] as const) {
    await t.test(label, () => {
      for (const value of values) assert.throws(() => readContaboPilotConfig({ CONTABO_PILOT_TOKEN: TOKEN, [variable]: value }), errorIs("pilot_configuration_invalid", 503));
    });
  }
  for (const value of [null, {}, { ...config(18080), port: 1.5 }, { ...config(18080), token: TOKEN + "\n" }, { ...config(18080), timeoutMs: 999 }]) {
    await assert.rejects(probeContaboPilot(value as PilotConfig), errorIs("pilot_configuration_invalid", 503));
  }
});

test("success uses exactly two fixed authenticated requests and a fixed synthetic payload", async () => {
  const seen: Array<{ method: string | undefined; url: string | undefined; host: string | undefined; auth: string | undefined; body: string }> = [];
  const server = await fixture((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (part: Buffer) => chunks.push(part));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, host: req.headers.host, auth: req.headers.authorization, body: Buffer.concat(chunks).toString("utf8") });
      const answer = chat();
      answer.choices[0].message.content = " \n42\t";
      json(res, req.url === "/v1/models" ? models() : answer);
    });
  });
  try {
    const result = await probeContaboPilot(config(server.port));
    assert.deepEqual(result, {
      case: "arithmetic-v1", outcome: "passed", answer: "42",
      modelIdSha256: createHash("sha256").update(MODEL).digest("hex"),
      elapsedMs: result.elapsedMs, evidenceKind: "live_loopback_probe",
      modelIdentityVerified: false, deploymentVerified: false, agentMissionVerified: false,
    });
    assert(Number.isInteger(result.elapsedMs) && result.elapsedMs >= 0);
    assert(!JSON.stringify(result).includes(MODEL));
    assert.equal(seen.length, 2);
    assert.deepEqual(seen.map(({ method, url }) => ({ method, url })), [{ method: "GET", url: "/v1/models" }, { method: "POST", url: "/v1/chat/completions" }]);
    for (const request of seen) {
      assert.equal(request.auth, `Bearer ${TOKEN}`);
      assert.equal(request.host, `127.0.0.1:${server.port}`);
    }
    assert.equal(seen[0].body, "");
    assert.deepEqual(JSON.parse(seen[1].body), {
      model: MODEL, messages: [{ role: "user", content: "What is 17 + 25? Reply with only the integer." }],
      max_tokens: 512, stream: false, temperature: 0,
    });
  } finally { await server.close(); }
});

test("models must contain 1 to 64 bounded unique nonempty IDs; invalid metadata never reaches POST", async (t) => {
  const cases: unknown[] = [null, {}, { data: [] }, { data: null }, { data: [{ id: MODEL }, { id: MODEL }] }, { data: Array.from({ length: 65 }, (_, i) => ({ id: `m${i}` })) }, { data: [null] }, { data: [{ id: "" }] }, { data: [{ id: " \n " }] }, { data: [{ id: "x".repeat(513) }] }, { data: [{ id: "bad\u0000id" }] }, { data: [{ id: 42 }] }];
  for (const [index, response] of cases.entries()) await t.test(`invalid model metadata ${index}`, async () => {
    let requests = 0;
    const server = await fixture((_req, res) => { requests++; json(res, response); });
    try { await assert.rejects(probeContaboPilot(config(server.port)), errorIs("gateway_response_invalid", 502)); assert.equal(requests, 1); }
    finally { await server.close(); }
  });
});

test("a router's list: the probe asks for the preferred alias, else the first one it serves", async (t) => {
  for (const [label, ids, expected] of [
    ["preferred served", ["deepseek-9b", "kimi-k3-9b", "qwen4-35b-a3b"], "qwen4-35b-a3b"],
    ["preferred absent", ["deepseek-9b", "kimi-k3-9b"], "deepseek-9b"],
  ] as const) await t.test(label, async () => {
    let body: { model?: string } = {};
    const server = await fixture((req, res) => {
      if (req.url === "/v1/models") return json(res, { data: ids.map((id) => ({ id })) });
      const chunks: Buffer[] = [];
      req.on("data", (part: Buffer) => chunks.push(part));
      req.on("end", () => {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        json(res, { model: expected, choices: [{ finish_reason: "stop", message: { role: "assistant", content: "42" } }] });
      });
    });
    try {
      const result = await probeContaboPilot(config(server.port));
      assert.equal(result.outcome, "passed");
      assert.equal(body.model, expected);
    } finally { await server.close(); }
  });
});

test("chat requires the same model, a single stopped text answer and no tools or thought stripping", async (t) => {
  const responses: unknown[] = [
    {}, { ...chat(), model: "other" }, { ...chat(), model: undefined }, { ...chat(), choices: [] },
    { ...chat(), choices: [...chat().choices, ...chat().choices] },
    ...["length", "tool_calls", null].map((finish_reason) => ({ model: MODEL, choices: [{ ...chat().choices[0], finish_reason }] })),
    ...["43", "<think>sensitive-upstream</think>42", "The answer is 42.", null, ["42"]].map((content) => ({ model: MODEL, choices: [{ ...chat().choices[0], message: { role: "assistant", content } }] })),
    ...["tool_calls", "tool_call", "function_call"].map((key) => ({ model: MODEL, choices: [{ ...chat().choices[0], message: { ...chat().choices[0].message, [key]: [{ name: "sensitive-upstream" }] } }] })),
    { model: MODEL, choices: [{ ...chat().choices[0], message: { role: "user", content: "42" } }] },
    { ...chat(), tool_calls: [{ name: "sensitive-upstream" }] },
  ];
  for (const [index, response] of responses.entries()) await t.test(`invalid answer ${index}`, async () => {
    const server = await fixture((req, res) => json(res, req.url === "/v1/models" ? models() : response));
    try { await assert.rejects(probeContaboPilot(config(server.port)), errorIs("gateway_response_invalid", 502)); }
    finally { await server.close(); }
  });
});

test("HTTP failures have constant redacted codes and do not echo error bodies", async (t) => {
  for (const [status, code, publicStatus] of [[401, "gateway_unauthorized", 502], [403, "gateway_unauthorized", 502], [429, "gateway_busy", 429], [504, "gateway_timeout", 504], [502, "gateway_unavailable", 503], [503, "gateway_unavailable", 503], [500, "gateway_response_invalid", 502]] as const) {
    await t.test(`upstream ${status}`, async () => {
      const server = await fixture((_req, res) => json(res, { message: `sensitive-upstream ${TOKEN}` }, status));
      try { await assert.rejects(probeContaboPilot(config(server.port)), errorIs(code, publicStatus)); }
      finally { await server.close(); }
    });
  }
});

test("redirects are not followed and credentials never reach a redirect or environment proxy", async () => {
  let destinationCalls = 0;
  const destination = await fixture((_req, res) => { destinationCalls++; json(res, models()); });
  const server = await fixture((_req, res) => { res.writeHead(307, { Location: `http://127.0.0.1:${destination.port}/sensitive-upstream` }); res.end(TOKEN); });
  const proxyKeys = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy", "NO_PROXY", "no_proxy", "NODE_USE_ENV_PROXY"];
  const previous = Object.fromEntries(proxyKeys.map((key) => [key, process.env[key]]));
  try {
    for (const key of proxyKeys) process.env[key] = key === "NODE_USE_ENV_PROXY" ? "1" : key.toLowerCase() === "no_proxy" ? "" : `http://127.0.0.1:${destination.port}`;
    await assert.rejects(probeContaboPilot(config(server.port)), errorIs("gateway_response_invalid", 502));
    assert.equal(destinationCalls, 0);
  } finally {
    for (const key of proxyKeys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    await server.close(); await destination.close();
  }
});

test("malformed JSON, invalid UTF-8, MIME types and truncated bodies fail closed", async (t) => {
  const handlers: RequestListener[] = [
    (_req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"sensitive-upstream":'); },
    (_req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(Buffer.from([0xff])); },
    (_req, res) => { res.writeHead(200, { "Content-Type": "text/plain" }); res.end(JSON.stringify(models())); },
    (_req, res) => { res.writeHead(200); res.end(JSON.stringify(models())); },
    (_req, res) => { res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip" }); res.end(JSON.stringify(models())); },
    (_req, res) => { res.writeHead(200, { "Content-Type": "application/json", "Content-Length": 1000 }); res.end(JSON.stringify(models())); },
    (_req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"data":[{"id":"model"}],"number":1e400}'); },
    (_req, res) => { res.writeHead(101, { Upgrade: "sensitive-upstream", Connection: "Upgrade" }); res.end(); },
  ];
  for (const [index, handler] of handlers.entries()) await t.test(`invalid wire response ${index}`, async () => {
    const server = await fixture(handler);
    try { await assert.rejects(probeContaboPilot(config(server.port)), errorIs("gateway_response_invalid", 502)); }
    finally { await server.close(); }
  });
});

test("JSON limit covers declared length and actual streamed bytes", async (t) => {
  for (const declareLength of [true, false]) await t.test(`declared length ${declareLength}`, async () => {
    const server = await fixture((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json", ...(declareLength ? { "Content-Length": MAX_BYTES + 1 } : {}) });
      res.end(" ".repeat(MAX_BYTES + 1));
    });
    try { await assert.rejects(probeContaboPilot(config(server.port)), errorIs("gateway_response_invalid", 502)); }
    finally { await server.close(); }
  });
});

test("the deadline is total across model discovery and completion", async () => {
  let requests = 0;
  const server = await fixture((req, res) => {
    requests++;
    const timer = setTimeout(() => json(res, req.url === "/v1/models" ? models() : chat()), 650);
    res.on("close", () => clearTimeout(timer));
  });
  try {
    await assert.rejects(probeContaboPilot(config(server.port, 1000)), errorIs("gateway_timeout", 504));
    assert.equal(requests, 2);
  } finally { await server.close(); }
});

test("deadline includes slow response bodies rather than resetting on activity", async () => {
  const server = await fixture((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write("{");
    const timer = setInterval(() => res.write(" "), 50);
    res.on("close", () => clearInterval(timer));
  });
  try { await assert.rejects(probeContaboPilot(config(server.port, 1000)), errorIs("gateway_timeout", 504)); }
  finally { await server.close(); }
});

test("deadline includes a server that sends no headers", async () => {
  const server = await fixture(() => {});
  try { await assert.rejects(probeContaboPilot(config(server.port, 1000)), errorIs("gateway_timeout", 504)); }
  finally { await server.close(); }
});

test("cancellation is immediate, stops I/O and never exposes the caller's reason", async () => {
  let requests = 0;
  const controller = new AbortController();
  const server = await fixture((_req, res) => {
    requests++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write("{");
    controller.abort(new Error(`sensitive-upstream ${TOKEN}`));
  });
  try {
    const preAborted = new AbortController();
    preAborted.abort(new Error(TOKEN));
    await assert.rejects(probeContaboPilot(config(server.port), preAborted.signal), errorIs("probe_cancelled", 499));
    assert.equal(requests, 0);
    await assert.rejects(probeContaboPilot(config(server.port), controller.signal), errorIs("probe_cancelled", 499));
    assert.equal(requests, 1);
  } finally { await server.close(); }
});

test("connection failure has no network details", async () => {
  const closed = await fixture((_req, res) => res.end());
  await closed.close();
  await assert.rejects(probeContaboPilot(config(closed.port)), errorIs("gateway_unavailable", 503));
});

test("caller mutation cannot change the port, token or deadline between requests", async () => {
  let requests = 0;
  let settings: PilotConfig;
  const server = await fixture((req, res) => {
    requests++;
    assert.equal(req.headers.authorization, `Bearer ${TOKEN}`);
    settings.port = 1; settings.token = "sensitive-upstream"; settings.timeoutMs = 1;
    json(res, req.url === "/v1/models" ? models() : chat());
  });
  settings = config(server.port);
  try { assert.equal((await probeContaboPilot(settings)).outcome, "passed"); assert.equal(requests, 2); }
  finally { await server.close(); }
});
