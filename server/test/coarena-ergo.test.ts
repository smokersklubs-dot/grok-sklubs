import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ToolSpec } from "../src/llm/types.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-coarena-ergo-"));
const { artifactCreateSchema, artifactUpdateSchema, toolSchema } = await import("../src/artifacts/schemas.js");
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");

const tools: ToolSpec[] = [
  { name: "artifact_create", description: "Create an artifact", inputSchema: toolSchema(artifactCreateSchema) },
  { name: "artifact_update", description: "Update an artifact", inputSchema: toolSchema(artifactUpdateSchema) },
];

for (const [baseUrl, model, normalize] of [
  ["https://coarena.ai/api/v1", "ergo-1-0", true],
  ["https://coarena.ai/api/v1/", "amazon/ergo-1-0", true],
  ["https://coarena.ai/api/v1", "grok-4-7", false],
  ["https://coarena.ai.example/v1", "ergo-1-0", false],
] as const) {
  test(`tool schemas sent to ${baseUrl} with ${model}`, async () => {
    const expected = structuredClone(tools);
    const provider = new OpenAiCompatProvider({
      id: "test", label: "test", baseUrl, apiKeyEnv: "", apiKey: () => "test", models: [model],
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init.body));
        const [create, update] = body.tools.map((tool: { function: { parameters: unknown } }) => tool.function.parameters);
        if (normalize) {
          const creation = structuredClone(artifactCreateSchema);
          const revision = structuredClone(artifactUpdateSchema);
          delete creation.properties!.html.maxLength;
          delete revision.properties!.changes.items!.properties!.content.maxLength;
          delete revision.properties!.changes.items!.properties!.edits.items!.properties!.replace.maxLength;
          assert.deepEqual(create, creation);
          assert.deepEqual(update, revision);
        } else {
          assert.deepEqual(create, artifactCreateSchema);
          assert.deepEqual(update, artifactUpdateSchema);
        }
        return new Response('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      },
    });
    const result = await provider.runTurn({ model, system: "Test", messages: [], tools, effort: "low" });
    assert.deepEqual(result.content, [{ type: "text", text: "OK" }]);
    assert.deepEqual(tools, expected, "the server must keep the original schemas for tool validation");
  });
}
