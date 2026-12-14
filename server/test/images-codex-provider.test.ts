import assert from "node:assert/strict";
import { test } from "node:test";

// Codex subscription image provider (images.ts "codex" kind): opt-in only, server-level, no API key.
// Provider selection reads the environment at call time, so this test env-patches around it.
const { imageServices } = await import("../src/images.js");

test("codex image provider is off by default, selectable via IMAGE_PROVIDERS when enabled", () => {
  const saved = { codex: process.env.SKLUBOT_CODEX_IMAGE, providers: process.env.IMAGE_PROVIDERS };
  try {
    delete process.env.SKLUBOT_CODEX_IMAGE;
    delete process.env.IMAGE_PROVIDERS;
    assert.equal(imageServices().some((s) => s.kind === "codex"), false);
    process.env.SKLUBOT_CODEX_IMAGE = "1";
    process.env.IMAGE_PROVIDERS = "codex";
    const svcs = imageServices();
    assert.equal(svcs.length, 1);
    assert.equal(svcs[0].kind, "codex");
    assert.equal(svcs[0].baseUrl, "");
    assert.equal(svcs[0].apiKey, "");
  } finally {
    if (saved.codex === undefined) delete process.env.SKLUBOT_CODEX_IMAGE;
    else process.env.SKLUBOT_CODEX_IMAGE = saved.codex;
    if (saved.providers === undefined) delete process.env.IMAGE_PROVIDERS;
    else process.env.IMAGE_PROVIDERS = saved.providers;
  }
});
