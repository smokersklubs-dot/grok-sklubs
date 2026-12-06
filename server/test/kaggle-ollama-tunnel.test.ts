import assert from "node:assert/strict";
import { test } from "node:test";
import { isCloudflareQuickTunnel, OpenAiCompatProvider } from "../src/llm/openai-compat.js";
import type { TurnRequest } from "../src/llm/types.js";

const turn = (extra: Partial<TurnRequest> = {}): TurnRequest => ({
  model: "qwen3:14b", system: "Réponds en français",
  messages: [{ role: "user", content: [{ type: "text", text: "Bonjour" }] }],
  tools: [], effort: "low", ...extra,
});

test("only genuine HTTPS Quick Tunnel hosts disable streaming", () => {
  assert.equal(isCloudflareQuickTunnel("https://example-123.trycloudflare.com/v1"), true);
  assert.equal(isCloudflareQuickTunnel("http://example.trycloudflare.com/v1"), false);
  assert.equal(isCloudflareQuickTunnel("https://trycloudflare.com.evil.example/v1"), false);
  assert.equal(isCloudflareQuickTunnel("https://api.openai.com/v1"), false);
});

test("SKLUBOT can call a Kaggle Ollama Quick Tunnel with JSON instead of SSE", async () => {
  let sent: any;
  let calledUrl = "";
  let received = "";
  const provider = new OpenAiCompatProvider({
    id: "kaggle", label: "Kaggle", baseUrl: "https://sample.trycloudflare.com/v1",
    apiKeyEnv: "", apiKey: () => "secret-token", models: ["qwen3:14b"],
    fetch: async (url, init) => {
      calledUrl = url;
      sent = JSON.parse(String(init.body));
      assert.equal((init.headers as Record<string, string>).authorization, "Bearer secret-token");
      return new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "Bonjour depuis Kaggle" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const result = await provider.runTurn(turn({ onText: (x) => { received += x; } }));
  assert.equal(calledUrl, "https://sample.trycloudflare.com/v1/chat/completions");
  assert.equal(sent.stream, false);
  assert.equal("stream_options" in sent, false);
  assert.equal(received, "Bonjour depuis Kaggle");
  assert.deepEqual(result.content, [{ type: "text", text: "Bonjour depuis Kaggle" }]);
  assert.equal(result.usage.inputTokens, 11);
  assert.equal(result.usage.outputTokens, 4);
  assert.equal(result.stopReason, "end");
});

test("Kaggle Ollama non-stream tool calls are preserved for SKLUBOT agents", async () => {
  const started: string[] = [];
  const provider = new OpenAiCompatProvider({
    id: "kaggle", label: "Kaggle", baseUrl: "https://example.trycloudflare.com/v1",
    apiKeyEnv: "", apiKey: () => "secret", models: ["qwen3:14b"],
    fetch: async () => new Response(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "", tool_calls: [
        { id: "call_1", type: "function", function: { name: "get_time", arguments: '{"city":"Paris"}' } },
      ] }, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 9, completion_tokens: 8 },
    }), { headers: { "content-type": "application/json" } }),
  });
  const result = await provider.runTurn(turn({ onToolStart: (_id, name) => started.push(name) }));
  assert.deepEqual(started, ["get_time"]);
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.content, [{ type: "tool_use", id: "call_1", name: "get_time", input: { city: "Paris" } }]);
});

test("other OpenAI-compatible providers keep their existing SSE transport", async () => {
  let sent: any;
  const provider = new OpenAiCompatProvider({
    id: "other", label: "Other", baseUrl: "https://other.example/v1",
    apiKeyEnv: "", apiKey: () => "secret", models: ["qwen3:14b"],
    fetch: async (_url, init) => {
      sent = JSON.parse(String(init.body));
      return new Response(["data: {\"choices\":[{\"delta\":{\"content\":\"stream works\"},\"finish_reason\":\"stop\"}]}", "", "data: [DONE]", "", ""].join("\n"), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  const result = await provider.runTurn(turn());
  assert.equal(sent.stream, true);
  assert.deepEqual(sent.stream_options, { include_usage: true });
  assert.deepEqual(result.content, [{ type: "text", text: "stream works" }]);
});

test("a Quick Tunnel timeout (524) or closed tunnel (530) goes to the backup model, never a new try", async () => {
  for (const status of [524, 530]) {
    const provider = new OpenAiCompatProvider({
      id: "kaggle", label: "Kaggle", baseUrl: "https://example.trycloudflare.com/v1",
      apiKeyEnv: "", apiKey: () => "secret", models: ["qwen3:14b"],
      fetch: async () => new Response("error code: " + status, { status }),
    });
    await assert.rejects(provider.runTurn(turn()), (err: any) => {
      assert.equal(err.transient, false);
      assert.equal(err.status, status);
      assert.equal(err.code, status === 524 ? "timeout" : null);
      return true;
    });
  }
});

test("the same 524 from an ordinary provider keeps its usual new tries", async () => {
  const provider = new OpenAiCompatProvider({
    id: "other", label: "Other", baseUrl: "https://other.example/v1",
    apiKeyEnv: "", apiKey: () => "secret", models: ["m"],
    fetch: async () => new Response("timeout", { status: 524 }),
  });
  await assert.rejects(provider.runTurn(turn()), (err: any) => err.transient === true);
});

test("Ollama's `reasoning` field reaches the reasoning view through a Quick Tunnel", async () => {
  let thought = "";
  const provider = new OpenAiCompatProvider({
    id: "kaggle", label: "Kaggle", baseUrl: "https://example.trycloudflare.com/v1",
    apiKeyEnv: "", apiKey: () => "secret", models: ["qwen3:14b"],
    fetch: async () => new Response(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "Bonjour", reasoning: "Je salue." }, finish_reason: "stop" }],
    }), { headers: { "content-type": "application/json" } }),
  });
  const result = await provider.runTurn(turn({ onReasoning: (d) => { thought += d; } }));
  assert.equal(thought, "Je salue.");
  assert.deepEqual(result.content, [{ type: "text", text: "Bonjour" }]);
});
