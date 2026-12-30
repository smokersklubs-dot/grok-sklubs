import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, catalogFor } from "../src/catalog.js";

const expected = [
  ["figma", "https://mcp.figma.com/mcp", "oauth", "dynamic"],
  ["atlassian", "https://mcp.atlassian.com/v2/mcp", "oauth", "dynamic"],
  ["expo", "https://mcp.expo.dev/mcp", "oauth", "dynamic"],
  ["microsoft-learn", "https://learn.microsoft.com/api/mcp", "none", undefined],
  ["vercel", "https://mcp.vercel.com", "oauth", "dynamic"],
  ["airtable", "https://mcp.airtable.com/mcp", "oauth", "dynamic"],
  ["supabase", "https://mcp.supabase.com/mcp?read_only=true&features=database,docs", "oauth", "dynamic"],
  ["postiz", "https://mcp.postiz.com/mcp-oauth-dynamic", "oauth", "dynamic"],
  ["gitlab", "https://gitlab.com/api/v4/mcp", "oauth", "dynamic"],
  ["cloudflare-api", "https://mcp.cloudflare.com/mcp", "token", undefined],
  ["runpod", "https://mcp.runpod.io/", "token", undefined],
  ["canva", "https://api.canva.com/connect/v1/mcp", "oauth", "manual"],
  ["fal-docs", "https://fal.ai/docs/mcp", "none", undefined],
  ["runpod-docs", "https://docs.runpod.io/mcp", "none", undefined],
] as const;

test("official catalogue additions have exact public HTTPS addresses and documented auth", () => {
  const all = catalogFor("fr");
  assert.equal(new Set(all.map(a => a.id)).size, all.length, "unique catalogue IDs");
  for (const [id, endpoint, auth, mode] of expected) {
    const app = CATALOG.find(a => a.id === id)!;
    assert.ok(app, id);
    assert.equal(app.url, endpoint);
    const url = new URL(app.url);
    assert.equal(url.protocol, "https:");
    assert.equal(url.username + url.password + url.hash, "");
    assert.equal(app.auth, auth);
    assert.equal(app.oauthClient, mode);
    assert.equal(app.instanceUrl, undefined);
    assert.equal(app.native, undefined);
    const localized = all.find(a => a.id === id)!;
    assert.notEqual(localized.description, app.description);
    if (app.tokenHelp) assert.notEqual(localized.tokenHelp, app.tokenHelp);
    assert.ok(Object.keys(localized).every(k => ["id","name","category","description","url","auth","oauthClient","tokenHelp"].includes(k)), "public metadata only");
    assert.ok(!Object.keys(localized).some(k => /token_enc|client_secret|password|private|apiKey|ready/i.test(k)));
  }
  assert.equal(new URL(all.find(a => a.id === "supabase")!.url).searchParams.get("read_only"), "true");
  assert.equal(new URL(all.find(a => a.id === "supabase")!.url).searchParams.get("features"), "database,docs");
  assert.match(all.find(a => a.id === "fal-docs")!.description, /ne génère pas/);
  for (const id of ["shopify", "dropbox", "fal", "make", "trello", "elevenlabs"]) assert.ok(!CATALOG.some(a => a.id === id), `${id} not falsely advertised as qualified`);
});

test("every official catalogue addition has a real description and connection guidance in all supported languages", () => {
  for (const locale of ["fr", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const) {
    const localized = catalogFor(locale);
    for (const [id] of expected) {
      const source = CATALOG.find(a => a.id === id)!;
      const app = localized.find(a => a.id === id)!;
      assert.ok(app.description.trim(), `${locale} ${id} description`);
      assert.notEqual(app.description, source.description, `${locale} ${id} description fallback`);
      if (source.tokenHelp) {
        assert.ok(app.tokenHelp.trim(), `${locale} ${id} instructions`);
        assert.notEqual(app.tokenHelp, source.tokenHelp, `${locale} ${id} instructions fallback`);
      }
      assert.equal(app.url, source.url, `${locale} ${id} endpoint`);
      assert.equal(app.auth, source.auth, `${locale} ${id} auth`);
    }
  }
});
