import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

// One disposable account. Model decisions and speech recognition are scripted. No mailbox,
// external provider, microphone or network listener. The two models share no private state.
const dir = mkdtempSync(join(tmpdir(), "companion-quote-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1",
  OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", DEFAULT_MODEL: "quotation:sales", COMPUTER: "browser",
});
for (const k of ["HOSTED_MODE", "MAX_BOTS", "ALLOWED_EMAILS", "AUX_MODEL", "OPENAI_API_KEY", "SETUP_CODE"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { users, bots, sections, rows } = await import("../src/store.js");
const { q, db } = await import("../src/db.js");
const { getLive } = await import("../src/bus.js");
const { listFiles, readLibraryFile } = await import("../src/computer.js");
const { submitUserMessage, interrupt } = await import("../src/agent/loop.js");
const { VoiceSession } = await import("../src/voice/session.js");
const { wavOf } = await import("../src/voice/vad.js");
// Synthetic PCM, not a zero-filled header: actual speech delivery requires a playable WAV.
const fakeSpeechWav = () => wavOf(new Int16Array(4800).fill(100), 24000);
const { rebuiltContext } = await import("../src/agent/session-rebuild.js");
process.once("exit", () => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const trace: string[] = [];
let waiting = false, interrupted = false, error: unknown;
const resume = "Reprends le devis vérifié et garde seulement un brouillon privé.";
const query = "Tarif unitaire sachets Mylar";
const draft = "brouillon-devis.md";
const content = (parts: TurnRequest["messages"][number]["content"]) =>
  parts.map(p => p.type === "text" ? p.text : "").join("\n");

// Read only what the application actually gave this model. In particular the resumed
// model has no fallback to prices or quantities in the setup, helper or previous model.
async function scripted(req: TurnRequest): Promise<TurnResult> {
  const { model, messages } = req;
  const last = messages.at(-1)!.content;
  const said = content(last);
  const result = last.find(b => b.type === "tool_result");
  const reply = (text: string): TurnResult => {
    req.onText?.(text);
    return { content: [{ type: "text", text }], stopReason: "end", model, usage };
  };
  if (!req.tools.length) return reply("{}"); // Optional background analyses are inert.
  const call = (name: string, input: Record<string, unknown>): TurnResult => {
    assert.ok(req.tools.some(t => t.name === name), "tool unavailable: " + name);
    trace.push(model + "/" + name);
    return { content: [{ type: "tool_use", id: "quote_" + trace.length, name, input }], stopReason: "tool_use", model, usage };
  };
  const received = result ? content(result.content) : "";
  assert.ok(!result?.isError, received);
  if (model === "sales") {
    if (result?.toolUseId === "quote_1") {
      assert.match(received, /Ask which country/);
      assert.doesNotMatch(received, /€|Grille A|Grille B/);
      return reply("Quel est le pays de livraison ?");
    }
    if (!result && said.includes("Premier devis")) return call("docs_search", { query });
    if (!result && said.includes("Finalement")) {
      const match = /Finalement, (\d+) sachets pour la (\w+)/.exec(said);
      assert.ok(match);
      return call("bot_message", { bot: "Controle", wait: true, wait_seconds: 45,
        message: "Vérifie le tarif pour " + match[1] + " sachets Mylar, destination " + match[2] + "." });
    }
    assert.match(received, /Controle answered:.*Contrôle de \d+ sachets/s);
    assert.ok(req.signal);
    waiting = true;
    return new Promise((_resolve, reject) => {
      req.signal!.addEventListener("abort", () => {
        interrupted = true;
        reject(new DOMException("Stopped", "AbortError"));
      }, { once: true });
    });
  }
  if (model === "review") {
    const task = messages.map(m => content(m.content)).join("\n");
    const request = /Vérifie le tarif pour (\d+) sachets Mylar, destination (\w+)/.exec(task);
    assert.ok(request);
    if (!result) return call("docs_search", { query, market: request[2] });
    assert.match(received, /Grille A/);
    assert.doesNotMatch(received, /Grille B|77 €|Projet voisin/);
    const price = /unité (\d+) €/.exec(received);
    assert.ok(price);
    return reply("Contrôle de " + request[1] + " sachets, tarif " + price[1] + " € HT par unité (Grille A).");
  }
  assert.equal(model, "resume");
  if (result) {
    assert.match(received, /Saved as brouillon-devis.md/);
    return reply("Le brouillon privé est enregistré.");
  }
  assert.match(said, /Reprends le devis vérifié/);
  const customer = messages.filter(m => m.role === "user").map(m => content(m.content)).join("\n");
  const qty = /Finalement, (\d+) sachets/.exec(customer);
  assert.ok(qty, "the owner correction must reach the new model");
  const receipts = messages.flatMap(m => m.content.flatMap(b => b.type === "tool_result" && !b.isError ? [content(b.content)] : []));
  const checked = /Controle answered:.*?Contrôle de (\d+) sachets, tarif (\d+) € HT par unité \(([^)]+)\)/s.exec(receipts.join("\n"));
  assert.ok(checked, "the actual teammate receipt must survive Stop and the model change");
  assert.equal(checked[1], qty[1]);
  return call("file_save", { filename: draft, content: [
    "# Brouillon privé", qty[1] + " sachets Mylar × " + checked[2] + " € HT",
    "Total " + Number(qty[1]) * Number(checked[2]) + " € HT", "Source " + checked[3],
  ].join("\n") });
}

registerProvider({
  id: "quotation", label: "Synthetic quotation", models: ["sales", "review", "resume"], available: () => true,
  async runTurn(req) {
    try { return await scripted(req); }
    catch (e) { if (!req.signal?.aborted) error ??= e; throw e; }
  },
});

let cookie = "";
async function apiCall(method: string, url: string, body: object) {
  const response = await api.request(url, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  const session = response.headers.get("set-cookie");
  if (session) cookie = session.split(";")[0];
  const data = await response.json() as { bot?: { id: string } };
  assert.ok(response.ok, url + " " + JSON.stringify(data));
  return data;
}
async function until(done: () => boolean, label: string) {
  const deadline = Date.now() + 45000;
  while (!done()) {
    if (error) throw error;
    if (Date.now() > deadline) assert.fail("Timed out: " + label + " " + trace.join(", "));
    await sleep(20);
  }
  if (error) throw error;
}

test("correct a quotation, delegate a market check, stop, switch models and resume by voice into one private draft", async () => {
  const email = "sales@example.invalid";
  await apiCall("POST", "/auth/signup", { email, password: "example-secret-123", locale: "fr" });
  const owner = users.byEmail(email)!;
  const project = sections.create(owner.id, "Sachets").id;
  const other = sections.create(owner.id, "Autre marque").id;
  const create = async (name: string, model: string) => {
    const { bot } = await apiCall("POST", "/bots", { name, model: "quotation:" + model });
    bots.patch(bot!.id, { sectionId: project });
    return bots.byId(bot!.id)!;
  };
  const sales = await create("Commercial", "sales");
  const review = await create("Controle", "review");
  const url = "/bots/" + sales.id;
  const chat = () => rows.all(sales.id, sales.generation);
  const idle = () => !getLive(sales.id)?.running && !getLive(review.id)?.running;
  for (const [id, name, market, price] of [[project, "Grille A", "FR", 13], [project, "Grille B", "BE", 77], [other, "Projet voisin", "FR", 92]] as const) {
    await apiCall("POST", "/docbase", { kind: "section", id, name, market, text: query + ", unité " + price + " € HT." });
  }
  await apiCall("POST", url + "/messages", { text: "Premier devis pour 1000 sachets Mylar. Ne rien envoyer." });
  await until(() => idle() && chat().some(r => r.body.kind === "message" && r.body.text === "Quel est le pays de livraison ?"), "ambiguous tariff");
  await apiCall("POST", url + "/messages", { text: "Finalement, 2000 sachets pour la France. Fais vérifier le tarif." });
  await until(() => waiting, "teammate answer");
  await apiCall("POST", url + "/stop", {});
  await until(() => interrupted && idle(), "interrupted generation");
  assert.deepEqual(listFiles(sales.id), []);
  const receipts = q.all<{ history_stored_at: number | null }>("SELECT history_stored_at FROM agent_ask_receipts WHERE asker_id=? AND responder_id=?", sales.id, review.id);
  assert.equal(receipts.length, 1);
  assert.equal(typeof receipts[0].history_stored_at, "number");
  await apiCall("PATCH", url, { model: "quotation:resume" });
  const updated = bots.byId(sales.id)!;
  assert.equal(updated.model, "quotation:resume");
  assert.match(rebuiltContext({ bot: updated, generation: updated.generation, thread: 0 }, resume), /Finalement, 2000 sachets/);

  // The actual VoiceSession detects an utterance in PCM and obtains a fixed transcription.
  // Wire the owner transcript to the same queue entry point as the WebSocket bridge.
  const voice = new VoiceSession({
    send() {}, stt: async () => resume, tts: async () => fakeSpeechWav(),
    partials: false, bargeIn: { enabled: false, minSpeechMs: 100 },
    botBusy: () => !idle(), interrupt: () => interrupt(updated.id),
    submit(text) {
      rows.append(updated, { kind: "message", role: "user", text, origin: { kind: "voice", id: "", name: "Voice" } });
      submitUserMessage(updated, text, true);
    },
  });
  try {
    voice.onAudio(new Int16Array(8000).fill(4000));
    voice.onAudio(new Int16Array(16000));
    await until(() => idle() && chat().some(r => r.body.kind === "message" && r.body.text === "Le brouillon privé est enregistré."), "resumed draft");
  } finally { voice.close(); }
  assert.equal(chat().filter(r => r.body.kind === "message" && r.body.origin?.kind === "voice" && r.body.text === resume).length, 1);
  assert.deepEqual(trace, ["sales/docs_search", "sales/bot_message", "review/docs_search", "resume/file_save"]);
  assert.equal(chat().filter(r => r.body.kind === "step" && r.body.tool === "file_save" && r.body.status === "done").length, 1);
  assert.deepEqual(listFiles(review.id), []);
  assert.deepEqual(listFiles(sales.id).map(f => f.name), [draft]);
  assert.equal(readLibraryFile(sales.id, draft).toString(), "# Brouillon privé\n2000 sachets Mylar × 13 € HT\nTotal 26000 € HT\nSource Grille A");
  assert.equal(q.get("SELECT 1 FROM sent_guard WHERE user_id=?", owner.id), undefined);
});
