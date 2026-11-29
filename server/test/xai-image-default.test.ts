import assert from "node:assert/strict";
import { test } from "node:test";
import { generateImage, imageService } from "../src/images.js";

// Contract checked against https://docs.x.ai/developers/model-capabilities/images/generation (2026-11-29).
// Run the media path against a base64 fixture, without a production request or an image download.
test("the xAI image path uses the documented Image 2.0 model and preserves an explicit model override", async (t) => {
  const names = ["IMAGE_API_KEY", "IMAGE_BASE_URL", "IMAGE_MODEL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "XAI_API_KEY", "XAI_BASE_URL"];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    process.env.XAI_API_KEY = "fixture-image-key";
    const calls: { url: string; body: any; auth: string | null }[] = [];
    t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      return Response.json({ data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1cAAAAASUVORK5CYII=" }] });
    });
    const first = await generateImage("Une fleur.");
    assert.equal(first.mime, "image/png");
    assert.ok(first.bytes.length > 0);
    assert.deepEqual(calls[0], { url: "https://api.x.ai/v1/images/generations", auth: "Bearer fixture-image-key",
      body: { model: "grok-imagine-image-2.0", prompt: "Une fleur.", n: 1 } });
    process.env.IMAGE_MODEL = "explicit-model";
    await generateImage("Un arbre.");
    assert.equal(calls[1].body.model, "explicit-model");
    delete process.env.IMAGE_MODEL;
    process.env.OPENAI_API_KEY = "fixture-openai-key";
    assert.equal(imageService()?.model, "gpt-image-1", "the existing provider precedence is unchanged");
  } finally {
    for (const name of names) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
  }
});
