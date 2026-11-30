// A fake, slow, OpenAI-compatible model server for load tests: free, local, no key. It speaks the streamed Chat
// Completions format the server's provider reads (server/src/llm/openai-compat.ts: `stream: true`, `data:` lines with
// choices[0].delta.content / delta.tool_calls, a final `usage` chunk, then `data: [DONE]` — the documented wire format,
// https://platform.openai.com/docs/api-reference/chat-streaming).
//
// Behaviour: waits FAKE_TTFT_MS (± 30 %) before the first word, then streams FAKE_TOKENS words at FAKE_TPS words/s.
// A message asking to publish a page ("publie la page …") runs the real tools: tool_search → page_publish → a short
// final answer, like a real model would. Requests without tools (memory, titles) get a tiny JSON answer.
//
//   node scripts/load/fake-model.mjs --port 39901 --ttft 800 --tps 40 --tokens 120
import http from "node:http";

export function startFakeModel({ port = 39901, ttftMs = 800, tps = 40, tokens = 120 } = {}) {
  const stats = { requests: 0, streams: 0, toolCalls: 0, active: 0, maxActive: 0 };
  const words = "Voici une réponse de test qui ressemble à celle d'un vrai modèle, avec des phrases courtes et quelques chiffres comme 42 ou 3,14 pour remplir le texte.".split(" ");
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url.endsWith("/models")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ data: [{ id: "fake" }] })); return; }
    if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) { res.writeHead(404); res.end(); return; }
    let raw = ""; for await (const c of req) raw += c;
    let body; try { body = JSON.parse(raw); } catch { res.writeHead(400); res.end(); return; }
    stats.requests++; stats.active++; stats.maxActive = Math.max(stats.maxActive, stats.active);
    let closed = false; res.on("close", () => { closed = true; });
    try {
      const msgs = body.messages ?? [];
      const tools = (body.tools ?? []).map((t) => t.function?.name);
      const last = msgs.at(-1) ?? {};
      const lastUser = [...msgs].reverse().find((m) => m.role === "user");
      const userText = typeof lastUser?.content === "string" ? lastUser.content : (lastUser?.content ?? []).filter((p) => p.type === "text").map((p) => p.text).join("\n");
      const said = userText.split("\n").filter((l) => !/^\[/.test(l)).join(" ").trim();
      const prevCall = [...msgs].reverse().find((m) => m.role === "assistant" && m.tool_calls?.length)?.tool_calls?.[0]?.function?.name;
      const id = `chatcmpl-${Math.random().toString(36).slice(2)}`;
      const send = (obj) => { if (!closed) res.write(`data: ${JSON.stringify(obj)}\n\n`); };
      const chunk = (delta, finish = null) => send({ id, object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] });
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const ttft = ttftMs * (0.7 + Math.random() * 0.6);
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      stats.streams++;
      await wait(ttft);
      const toolCall = async (name, args) => {
        stats.toolCalls++;
        chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${Math.random().toString(36).slice(2)}`, type: "function", function: { name, arguments: "" } }] });
        const s = JSON.stringify(args);
        for (let i = 0; i < s.length; i += 400) { chunk({ tool_calls: [{ index: 0, function: { arguments: s.slice(i, i + 400) } }] }); await wait(10); }
        chunk({}, "tool_calls");
      };
      const wantsPage = /publie la page|publish the page/i.test(said);
      if (!tools.length) {
        chunk({ role: "assistant", content: '{"facts": []}' }); chunk({}, "stop");
      } else if (wantsPage && last.role === "user" && tools.includes("tool_search") && !tools.includes("page_publish")) {
        await toolCall("tool_search", { query: "page_publish" });
      } else if (wantsPage && tools.includes("page_publish") && prevCall !== "page_publish") {
        const n = Math.floor(Math.random() * 1e6);
        await toolCall("page_publish", { name: `rapport-${n}`, title: `Rapport ${n}`, visibility: "link", user_quote: said.slice(0, 200),
          html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport ${n}</title></head><body><h1>Rapport ${n}</h1>${"<p>Ligne de rapport pour le test de charge.</p>".repeat(40)}</body></html>` });
      } else {
        chunk({ role: "assistant", content: "" });
        const n = prevCall ? Math.min(20, tokens) : tokens;
        for (let i = 0; i < n && !closed; i++) { chunk({ content: (i ? " " : "") + words[i % words.length] }); await wait(1000 / tps); }
        chunk({}, "stop");
      }
      send({ id, object: "chat.completion.chunk", model: body.model, choices: [], usage: { prompt_tokens: Math.round(raw.length / 4), completion_tokens: tokens, total_tokens: Math.round(raw.length / 4) + tokens } });
      if (!closed) res.end("data: [DONE]\n\n");
    } finally { stats.active--; }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ port, stats, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
  const m = await startFakeModel({ port: arg("port", 39901), ttftMs: arg("ttft", 800), tps: arg("tps", 40), tokens: arg("tokens", 120) });
  console.log(`fake model on http://127.0.0.1:${m.port}/v1 (model "fake")`);
}
