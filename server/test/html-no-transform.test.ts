import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { htmlNoTransform } from "../src/hardening.js";

test("HTML pages ask proxies not to rewrite them, other responses and explicit choices are untouched", async () => {
  const app = new Hono();
  app.use("*", htmlNoTransform());
  app.get("/page", (c) => c.html("<!doctype html><title>x</title>"));
  app.get("/private", (c) => { c.header("cache-control", "private, no-store"); return c.html("<p>x</p>"); });
  app.get("/data", (c) => c.json({ ok: true }));
  assert.equal((await app.request("/page")).headers.get("cache-control"), "no-cache, no-transform");
  assert.equal((await app.request("/private")).headers.get("cache-control"), "private, no-store");
  assert.equal((await app.request("/data")).headers.get("cache-control"), null);
});
