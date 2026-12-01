/**
 * Gallery « groupes » (section=groupes): Settings → Models — the named model groups (operator view, the editor open with
 * view=edit), the quota gauge per key (credit, free requests, a refused key, a service that publishes nothing), and the
 * usage page's « Clé utilisée » and model switches. Its own stand-in for the four GET routes it reads.
 */
import { useState } from "react";
import { ModelGroupsPanel } from "../components/ModelGroups";
import { KeyQuotaPanel } from "../components/KeyQuota";
import { UsageKeysBlock } from "../components/UsageKeys";
import type { FixtureOptions } from "./fixtures";

const NOW = Date.now();
function data(o: FixtureOptions, empty: boolean): Record<string, unknown> {
  const L = o.long;
  return {
    "/models": { models: [
      { ref: "orfree:openrouter/free", provider: "OpenRouter (gratuit)", model: "openrouter/free", kind: "api" },
      { ref: "orfree:google/gemma-4-31b-it:free", provider: "OpenRouter (gratuit)", model: "google/gemma-4-31b-it:free", kind: "api" },
      { ref: "orfree:nvidia/nemotron-3-ultra-550b-a55b:free", provider: "OpenRouter (gratuit)", model: "nvidia/nemotron-3-ultra-550b-a55b:free", kind: "api" },
      { ref: "anthropic:claude-sonnet-5-5", provider: "Anthropic", model: "claude-sonnet-5-5", kind: "api" },
      { ref: "openai:gpt-5-mini", provider: "OpenAI-compatible", model: "gpt-5-mini", kind: "api" },
    ], defaultRef: "anthropic:claude-sonnet-5-5" },
    "/model-groups": { editable: true, groups: empty ? [] : [
      { name: "gratuit-solide", rule: "order", members: ["orfree:google/gemma-4-31b-it:free", "orfree:nvidia/nemotron-3-ultra-550b-a55b:free", "orfree:openrouter/free"], free: true, freeDefault: true, updatedAt: NOW },
      { name: L ? "equipe-redaction-et-relecture-des-contrats-clients" : "economique", rule: "cheapest", members: ["openai:gpt-5-mini", "anthropic:claude-sonnet-5-5"], free: false, freeDefault: false, updatedAt: NOW },
      { name: "tour-de-role", rule: "rotate", members: ["anthropic:claude-sonnet-5-5", "openai:gpt-5-mini"], free: false, freeDefault: false, updatedAt: NOW },
    ] },
    "/model-quota": { keys: empty ? [] : [
      { providerId: "up-or", providerName: L ? "OpenRouter de l'atelier de reliure (compte partagé)" : "OpenRouter", keyId: "main", keyName: "Clé principale", status: "ok", gauges: [{ kind: "credit_usd", left: 3.25, total: 5 }, { kind: "free_requests", left: 45, total: 50 }], checkedAt: NOW - 60_000 },
      { providerId: "up-or", providerName: "OpenRouter", keyId: "pk_1", keyName: "Travail", status: "refused", gauges: [], checkedAt: NOW - 60_000 },
      { providerId: "up-ds", providerName: "DeepSeek", keyId: "main", keyName: "Clé principale", status: "ok", gauges: [{ kind: "credit_usd", left: 12.4, total: null }], checkedAt: NOW - 60_000 },
      { providerId: "up-x", providerName: "Mistral", keyId: "main", keyName: "Clé principale", status: "unknown", gauges: [], checkedAt: NOW - 60_000 },
      { providerId: "orfree", providerName: "OpenRouter", keyId: "server", keyName: "@server-free", status: "ok", gauges: [{ kind: "free_share", left: 4, total: 30 }, { kind: "free_requests", left: null, total: null }], checkedAt: NOW - 60_000 },
    ] },
    "/usage/keys": empty ? { rows: [], switches: [] } : {
      rows: [
        { model: "nvidia/nemotron-3-ultra-550b-a55b:free", key: "@server-free", turns: 42, inputTokens: 120_000, outputTokens: 9_000, costUsd: 0 },
        { model: "deepseek-chat", key: "Travail", turns: 18, inputTokens: 80_000, outputTokens: 6_000, costUsd: 0.31 },
        { model: "claude-sonnet-5-5", key: "@server", turns: 5, inputTokens: 30_000, outputTokens: 2_000, costUsd: 0.08 },
      ],
      switches: [
        { at: NOW - 600_000, botId: "b1", botName: "jiren", from: "OpenRouter (gratuit) google/gemma-4-31b-it:free", to: "OpenRouter (gratuit) nvidia/nemotron-3-ultra-550b-a55b:free", reason: "limit", group: "gratuit-solide" },
        { at: NOW - 7_200_000, botId: "b1", botName: L ? "Assistant de veille concurrentielle et des salons" : "Veille", from: "deepseek-chat", to: "claude-sonnet-5-5", reason: "down", group: "" },
      ],
    },
  };
}

export function GalleryModelGroups({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  useState(() => {
    const prev = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const path = url.pathname.replace(/^\/api/, "");
      const d = data(o, empty);
      if ((init?.method ?? "GET").toUpperCase() === "GET" && path in d) return new Response(JSON.stringify(d[path]), { status: 200, headers: { "Content-Type": "application/json" } });
      return prev(input, init);
    };
    return true;
  });
  return (
    <div className="gallery-page is-auto settings-pane">
      <KeyQuotaPanel />
      <ModelGroupsPanel />
      <UsageKeysBlock />
    </div>
  );
}
