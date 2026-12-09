/**
 * WF02 — the real outside world for workflow steps (adapters over existing modules, no rewrite):
 *  - agent.ask → the companion's own model (or a chosen one the account can use), one call without tools, priced and
 *    recorded like any other (usage.ts);
 *  - agent.delegate → a task on the existing board (workboard.ts), assigned to the chosen companion;
 *  - data.http → guardedFetch (net.ts: public addresses only);
 *  - app.action → the account's connected apps (connectors.ts) through their existing authorization; a step marked
 *    read-only is refused when the app does not mark that tool read-only (so it cannot skip its approval);
 *  - social.draft → a Social Studio draft (social-draft-store.ts, PR #130). Never published from here;
 *  - design.creation → a Creation opened at the « study » stage for the chosen companion (agent/creations.ts table).
 * Every adapter checks that the companion / app belongs to the run's owner.
 */
import { randomUUID } from "node:crypto";
import { db, q } from "./db.js";
import { bots, newId, now } from "./store.js";
import { defaultModelRef, modelAvailable, resolveModel } from "./llm/index.js";
import { costOf, record } from "./usage.js";
import { isEngineRef } from "./agent/engine.js";
import { board } from "./workboard.js";
import { guardedFetch } from "./net.js";
import { connectors } from "./connectors.js";
import { createSocialDraftStore } from "./social-draft-store.js";
import { NodeError, type ExecutorDeps } from "./workflow-executors.js";
import "./agent/creations.js";

const ownAgent = (ownerId: string, botId: string) => {
  const bot = bots.owned(ownerId, botId);
  if (!bot || bot.kind !== "agent") throw new NodeError("This companion is not one of yours.", false);
  return bot;
};
const slugOf = (title: string) => title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "creation";
let socialStore: ReturnType<typeof createSocialDraftStore> | null = null;

export const liveDeps: ExecutorDeps = {
  async askAgent(ownerId, a) {
    const bot = ownAgent(ownerId, a.botId);
    if (a.model && !modelAvailable(a.model, ownerId)) throw new NodeError("The model chosen in this node is not set up for your account (à configurer).", false);
    const ref = a.model || bot.model || defaultModelRef();
    if (isEngineRef(ref)) throw new NodeError("This companion runs on a subscription engine: choose an API model in the node.", false);
    let resolved: ReturnType<typeof resolveModel>;
    try { resolved = resolveModel(ref, ownerId); } catch { throw new NodeError("No model is set up for this companion (à configurer).", false); }
    const { provider, model } = resolved;
    const res = await provider.runTurn({ model, system: a.system, tools: [], effort: "low", maxTokens: a.maxTokens, messages: [{ role: "user", content: [{ type: "text", text: a.prompt }] }], signal: a.signal });
    record(ownerId, bot.id, res.model, res.usage);
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("").trim();
    return { text, model: res.model, costUsd: costOf(res.model, res.usage, ownerId), botName: bot.name };
  },
  async delegate(ownerId, a) {
    ownAgent(ownerId, a.botId);
    const { task } = board.create(ownerId, { title: a.title, description: a.description, botId: a.botId });
    return { taskId: task.id };
  },
  async http(_ownerId, a) {
    const res = await guardedFetch(a.url, { method: a.method, headers: a.headers, body: a.body, signal: a.signal, redirect: "follow" });
    const reader = res.body?.getReader();
    let body = "";
    if (reader) {
      const dec = new TextDecoder();
      for (let total = 0; total < 1_000_000;) { const { done, value } = await reader.read(); if (done) break; total += value.length; body += dec.decode(value, { stream: true }); }
      void reader.cancel().catch(() => {});
    }
    return { status: res.status, body, contentType: res.headers.get("content-type") ?? "" };
  },
  async appCall(ownerId, a) {
    const tools = await connectors.toolsFor(ownerId);
    const tool = tools.find((t) => t.connectorId === a.connectorId && t.remoteName === a.tool);
    if (!tool) throw new NodeError("This app or action is not connected to your account (à configurer).", false);
    if (a.readOnly && !tool.readOnly) throw new NodeError("This app action is not read-only: remove « lecture seule » so it asks for your approval.", false);
    return connectors.call(a.connectorId, a.tool, a.args, undefined, a.signal);
  },
  async socialDraft(ownerId, a) {
    socialStore ??= createSocialDraftStore(db);
    const id = "sd_" + randomUUID().replace(/-/g, "").slice(0, 20);
    const item = socialStore.create(ownerId, { id, ownerId, status: "draft", title: a.title, text: a.text || a.title, platforms: a.platforms, scheduledAt: null, altText: a.altText });
    return { draftId: item.draft.id };
  },
  async creation(ownerId, a) {
    const bot = ownAgent(ownerId, a.botId);
    const base = slugOf(a.title);
    let slug = base;
    for (let i = 2; q.get("SELECT 1 FROM creations WHERE bot_id = ? AND slug = ?", bot.id, slug); i++) slug = `${base}-${i}`;
    const id = newId("cre");
    const t = now();
    q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at) VALUES (?, ?, ?, ?, 'study', ?, ?)", id, bot.id, slug, a.title.slice(0, 120), t, t);
    return { creationId: id, slug };
  },
};
