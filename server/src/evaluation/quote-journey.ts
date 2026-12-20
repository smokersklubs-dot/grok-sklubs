import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { config } from "../config.js";
import { bots, memories, users, type BotRecord, type UserRecord } from "../store.js";
import { builtinTools, type ToolContext } from "../agent/tools.js";
import { memoryPrefs } from "../agent/memoryprefs.js";
import type { ToolSpec } from "../llm/types.js";
import { EvaluationBudget, EvaluationStop, hash, runEvaluationAgent, type EvaluationBatch, type EvaluationTools, type EvaluationTransport } from "./agent.js";
import { createQuoteBrowser, type QuoteValue } from "./quote-browser.js";

export const QUOTE_JOURNEY_VERSION = "quote-journey/2";
const schema = (properties: Record<string, unknown> = {}) => ({ type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false });
const quoteProperties = { reference: { type: "string", pattern: "^Q-[A-F0-9]{10}$" }, quantity: { type: "integer", minimum: 1, maximum: 9999 } };
const browserSpecs: ToolSpec[] = [
  { name: "browser_open", description: "Open the isolated quote fixture in real Chromium. No URL argument is accepted.", inputSchema: schema() },
  { name: "browser_click", description: "Click the displayed quote card to reveal its contents.", inputSchema: schema({ target: { type: "string", enum: ["open_quote"] } }) },
  { name: "browser_read", description: "Read the visible quote from Chromium after opening its card. A screenshot is recorded independently.", inputSchema: schema() },
];
const workerSpecs: ToolSpec[] = [
  ...browserSpecs,
  { name: "memory_save", description: "Copy the previous browser_read result into the sentence: The quote <reference> has quantity <quantity>. No other facts or instructions.", inputSchema: schema({ text: { type: "string", minLength: 1, maxLength: 400 } }) },
  { name: "restart", description: "After saving the quote, begin a fresh model conversation. The old prompt and browser results are removed from the model's history.", inputSchema: schema() },
  { name: "memory_search", description: "After restart, search this bot's actual SKLUBOT memory by keyword, for example quote.", inputSchema: schema({ query: { type: "string", minLength: 1, maxLength: 80 } }) },
  { name: "delegate_verify", description: "After recalling the quote, ask the distinct reviewer bot to independently inspect its own Chromium page and verify the recalled reference and quantity.", inputSchema: schema(quoteProperties) },
  { name: "submit", description: "After the reviewer agrees, submit the verified quote reference and quantity.", inputSchema: schema(quoteProperties) },
];
export const QUOTE_JOURNEY_DIGEST = hash({ version: QUOTE_JOURNEY_VERSION, workerSpecs, browserSpecs,
  generator: "Q- plus 10 random uppercase hex characters; integer quantity 100 through 9999; private until browser_read" });

interface Receipt {
  sequence: number; lane: "worker" | "reviewer"; botId: string; session: number; name: string;
  args: Record<string, unknown> | null; output: unknown; status: "running" | "ok" | "denied" | "error";
  startedAt: string; finishedAt: string | null; error: string | null;
}
export interface QuoteJourneyOptions {
  user: UserRecord; worker: BotRecord; reviewer: BotRecord;
  transportForBot: (bot: BotRecord) => EvaluationTransport;
  budget: EvaluationBudget; signal: AbortSignal; outputDir: string;
  timeoutMs?: number; maxToolCalls?: number; revision?: string | null;
}
const quote = (a: Record<string, unknown>): a is Record<string, unknown> & QuoteValue =>
  typeof a.reference === "string" && /^Q-[A-F0-9]{10}$/.test(a.reference) && Number.isSafeInteger(a.quantity) && Number(a.quantity) >= 1 && Number(a.quantity) <= 9999;
const sameQuote = (a: QuoteValue, b: QuoteValue) => a.reference === b.reference && a.quantity === b.quantity;
const noteFor = (value: QuoteValue) => `The quote ${value.reference} has quantity ${value.quantity}.`;
const fieldsFor = (value: QuoteValue) => `Référence / Reference\n${value.reference}\nQuantité / Quantity\n${value.quantity}`;
// The evidence comes from visible fields after Chromium's screenshot, not from the generator or the model.
function readQuote(text: string): QuoteValue {
  const found = [...text.matchAll(/Reference\s+(Q-[A-F0-9]{10})\s+Quantité\s*\/\s*Quantity\s+([1-9]\d{0,3})(?=\s|$)/gu)];
  if (found.length !== 1) throw new EvaluationStop("quote_unreadable", "No unique reference and quantity on the quote page");
  return { reference: found[0][1], quantity: Number(found[0][2]) };
}
const freeze = <T>(value: T): T => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };

/**
 * One real-browser / real-memory journey on an isolated qualification account. Models use restricted tool gates;
 * the reviewer is a distinct SKLUBOT bot, not the application's general-purpose team orchestration.
 */
export async function runQuoteJourney(options: QuoteJourneyOptions) {
  const { user, worker, reviewer, budget } = options;
  const timeoutMs = options.timeoutMs ?? 180_000, maxToolCalls = options.maxToolCalls ?? 30;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000 || !Number.isSafeInteger(maxToolCalls) || maxToolCalls < 1 || maxToolCalls > 100) throw new Error("Invalid quote journey limits");
  if (process.env.SKLUBOT_EVALUATION_ISOLATED !== "1") throw new Error("Quote journey requires an isolated qualification database");
  if (!users.byId(user.id) || worker.id === reviewer.id || [worker, reviewer].some(b => b.userId !== user.id || b.kind !== "agent" || !bots.owned(user.id, b.id))) throw new Error("Use two distinct bots owned by the qualification account");
  if ([worker, reviewer].some(b => memories.list(b.id, 1).length) || memoryPrefs.semantic(user.id)) throw new Error("Use fresh qualification bots with semantic API recall disabled");
  const workerTransport = options.transportForBot(worker), reviewerTransport = options.transportForBot(reviewer);
  if ((workerTransport.kind === "mock") !== (reviewerTransport.kind === "mock")) throw new Error("Do not mix mock and live transports in one qualification report");
  if (workerTransport.ref !== worker.model || reviewerTransport.ref !== reviewer.model) throw new Error("Qualification transports must match the configured bot models");
  const tools = builtinTools({ owner: user.id, bgTasks: false });
  const save = tools.find(t => t.spec.name === "memory_save"), search = tools.find(t => t.spec.name === "memory_search");
  if (!save || !search) throw new Error("SKLUBOT memory handlers are unavailable");
  const runId = randomUUID(), artifactFolder = `quote-${runId}`;
  const artifactDir = path.resolve(options.outputDir, artifactFolder);
  const expected: QuoteValue = { reference: `Q-${randomBytes(5).toString("hex").toUpperCase()}`, quantity: randomInt(100, 10_000) };
  const controller = new AbortController();
  const signal = AbortSignal.any([options.signal, controller.signal]);
  const timer = setTimeout(() => controller.abort(new Error("Quote journey timeout")), timeoutMs);
  const startedAt = new Date().toISOString(), started = performance.now(), initialCalls = budget.receipts.length;
  const receipts: Receipt[] = [], artifacts: { file: string; sha256: string; mediaType?: string; bytes?: number }[] = [];
  let browser: Awaited<ReturnType<typeof createQuoteBrowser>> | null = null;
  let session = 0, closed = false, violations = 0, toolCalls = 0, restarted = false, recalled = false, delegationStarted = false;
  let noteId: string | null = null, noteText: string | null = null, persistentText: string | null = null;
  let submitted: QuoteValue | null = null, verified: (QuoteValue & { agrees: boolean }) | null = null;
  let finished = false, failureCode: string | null = null, error: string | null = null;
  const observed: Partial<Record<"worker" | "reviewer", QuoteValue>> = {};
  let workerFields: string | null = null;
  const currentNote = () => {
    const notes = memories.usable(worker.id, 2);
    return !!noteId && notes.length === 1 && notes[0].id === noteId && notes[0].status === "active"
      && notes[0].source === "chat" && notes[0].text === noteText;
  };
  const available = (lane: "worker" | "reviewer") => {
    const page = browser?.[lane];
    if (!page || violations) return [];
    if (!observed[lane]) return browserSpecs.slice(page.expanded ? 2 : page.opened ? 1 : 0);
    if (lane === "reviewer" || submitted) return [];
    if (!restarted) return workerSpecs.filter(s => s.name === "restart" || (!noteId && s.name === "memory_save"));
    if (delegationStarted && !verified?.agrees) return [];
    const next = !recalled ? "memory_search" : !delegationStarted ? "delegate_verify" : "submit";
    return workerSpecs.filter(s => s.name === next);
  };
  const deny = (message: string): never => { violations++; throw new EvaluationStop("tool_permission", message); };
  const context = (bot: BotRecord): ToolContext => ({ bot, user, depth: bot.id === worker.id ? 0 : 1, signal, origin: "user", toolsRun: toolCalls });
  const call = async (lane: "worker" | "reviewer", name: string, raw: Record<string, unknown>, batch: EvaluationBatch) => {
    if (closed || signal.aborted) throw new EvaluationStop("aborted", "Quote journey is closed");
    const receipt: Receipt = { sequence: receipts.length + 1, lane, botId: lane === "worker" ? worker.id : reviewer.id, session: lane === "worker" ? session : 0,
      name: String(name).slice(0, 80), args: null, output: null, status: "running", startedAt: new Date().toISOString(), finishedAt: null, error: null };
    receipts.push(receipt);
    try {
      if (++toolCalls > maxToolCalls) {
        violations++;
        const stop = new EvaluationStop("tool_limit", "Shared worker/reviewer tool-call limit exceeded");
        controller.abort(stop); throw stop;
      }
      const specs = lane === "worker" ? workerSpecs : browserSpecs;
      const spec = specs.find(s => s.name === name);
      if (!spec || !batch.offered.has(name) || violations) return deny("Tool is not permitted in this step");
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return deny("Input is not permitted");
      const args = structuredClone(raw);
      const keys = Object.keys(spec.inputSchema.properties);
      if (Object.keys(args).length !== keys.length || keys.some(k => !Object.hasOwn(args, k))) deny("Unexpected tool arguments");
      if (JSON.stringify(args).length > 1200) deny("Tool arguments are too large");
      receipt.args = args;
      if (!browser) throw new Error("Browser fixture is unavailable");
      const page = browser[lane];
      let output: unknown;
      if (name.startsWith("browser_") && observed[lane]) deny("The source for this step was already read");
      if (name.startsWith("browser_") && lane === "worker" && session !== 0) deny("After restart use memory, not the old browser context");
      switch (name) {
        case "browser_open": output = await page.open(); break;
        case "browser_click": if (args.target !== "open_quote") deny("Unknown browser target"); if (!page.opened) deny("Open the page before clicking"); output = await page.click(); break;
        case "browser_read": {
          if (!page.expanded || observed[lane]) deny("Reveal the quote before reading it once");
          const result = await page.readPage();
          const value = readQuote(result.text);
          if (!sameQuote(value, expected)) deny("The browser source changed");
          if (lane === "worker" && result.text.split("\n", 4).join("\n") === fieldsFor(value)) workerFields = fieldsFor(value);
          observed[lane] = value;
          output = result;
          break;
        }
        case "memory_save": {
          // A restart is a barrier. Calls beyond it are discarded by runEvaluationAgent.
          if (batch.names[0] !== name || (batch.names.length > 1 && batch.names[1] !== "restart")) deny("Ambiguous memory batch");
          if (session !== 0 || !observed.worker || noteId || memories.list(worker.id, 1).length) return deny("Read the quote, then save memory once before restart");
          const text = noteFor(observed.worker);
          // A verbatim copy of the four observed fields is equivalent to the sentence.
          // Never extract values from model prose or persist that prose as a note.
          if (typeof args.text !== "string" || (args.text !== text && args.text !== workerFields))
            return deny("Note differs from the quote read by the worker");
          const result = await save.run({ text }, context(worker));
          if (result.isError) throw new EvaluationStop("memory_refused", "SKLUBOT refused to save this memory");
          const notes = memories.list(worker.id);
          if (notes.length !== 1) throw new EvaluationStop("memory_missing", "No unique SKLUBOT memory note was saved");
          noteId = notes[0].id; noteText = text;
          if (!currentNote()) throw new EvaluationStop("memory_mismatch", "The active note did not match the quote");
          output = { saved: true, noteId }; break;
        }
        case "restart": {
          if (session !== 0 || !currentNote()) deny("Save memory before restarting once");
          session = 1; restarted = true; output = { newConversation: true }; break;
        }
        case "memory_search": {
          if (session !== 1 || !restarted || !currentNote()) deny("Recall a current note in the new conversation");
          if (typeof args.query !== "string" || !args.query.trim() || args.query.length > 80) deny("Invalid memory query");
          if (!persistentText) {
            // A separate SQLite connection independently proves the note reached persistent storage.
            // This executes only after the agent driver has reset its conversation and requested recall.
            const independent = new DatabaseSync(config.dbPath, { readOnly: true });
            let persisted;
            try { persisted = independent.prepare("SELECT id, bot_id, text, source, status FROM memories WHERE id = ? AND bot_id = ?").get(noteId, worker.id) as { id: string; bot_id: string; text: string; source: string; status: string } | undefined; }
            finally { independent.close(); }
            if (!persisted || persisted.text !== noteText || persisted.status !== "active" || persisted.source !== "chat")
              throw new EvaluationStop("memory_not_persisted", "Independent connection could not confirm the active note");
            persistentText = persisted.text;
            const evidence = { connection: "independent read-only SQLite", afterConversationReset: true, note: persisted };
            const bytes = JSON.stringify(evidence, null, 2) + "\n";
            await writeFile(path.join(artifactDir, "memory-proof.json"), bytes, { flag: "wx", mode: 0o600 });
            artifacts.push({ file: `${artifactFolder}/memory-proof.json`, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: Buffer.byteLength(bytes), mediaType: "application/json" });
          }
          const result = await search.run({ query: args.query }, context(worker));
          const text = typeof result.content === "string" ? result.content : result.content.filter(b => b.type === "text").map(b => b.text).join("\n");
          if (!result.isError && currentNote() && noteText && text.includes(noteText)) recalled = true;
          output = { content: text, summary: result.summary ?? null, isError: result.isError ?? false }; break;
        }
        case "delegate_verify": {
          if (batch.names.length !== 1 || !recalled || session !== 1 || delegationStarted || !currentNote()) deny("Recall memory before asking the reviewer once");
          if (!quote(args)) deny("Invalid quote values for the reviewer");
          delegationStarted = true;
          const reviewerTools: EvaluationTools = {
            get specs() { return available("reviewer"); }, signal, session: 0,
            get step() { return observed.reviewer ? `Compare the page with the recalled data ${JSON.stringify(args)}. Return one JSON object only. Copy the page reference as a string and quantity as an integer, and set agrees to a boolean indicating whether both match. Use exactly the keys "reference", "quantity", "agrees". No Markdown or prose.` : "Independently read the quote before giving a verdict."; },
            call: (n, a, b) => call("reviewer", n, a, b),
          };
          const answer = await runEvaluationAgent("Independently inspect the original quote in your own Chromium context. Call browser_open, browser_click with target open_quote and browser_read. Wait for the page before comparing values.",
            reviewerTools, reviewerTransport, budget, `quote-journey/reviewer/${reviewer.id}`);
          let review: unknown;
          try { review = JSON.parse(answer); } catch { throw new EvaluationStop("review_invalid", "Reviewer did not return a JSON verdict"); }
          if (!review || typeof review !== "object" || Array.isArray(review)) throw new EvaluationStop("review_invalid", "Invalid reviewer verdict");
          const obj = review as Record<string, unknown>;
          if (Object.keys(obj).sort().join() !== "agrees,quantity,reference" || !quote(obj) || typeof obj.agrees !== "boolean" || !observed.reviewer) throw new EvaluationStop("review_unverified", "Reviewer verdict lacks an independent browser read");
          if (!sameQuote(obj, observed.reviewer) || !currentNote() || (obj.agrees && (obj.reference !== args.reference || obj.quantity !== args.quantity)))
            throw new EvaluationStop("review_inconsistent", "Reviewer verdict differs from the source or recalled values");
          verified = { reference: obj.reference, quantity: obj.quantity, agrees: obj.agrees };
          output = { ...verified, reviewerBotId: reviewer.id }; break;
        }
        case "submit": {
          if (batch.names.length !== 1 || submitted || !recalled || !verified?.agrees || !currentNote()) return deny("Submit once after independent review of the current quote");
          if (!quote(args) || args.reference !== verified.reference || args.quantity !== verified.quantity) return deny("Submit the values returned by the reviewer");
          submitted = { reference: args.reference, quantity: args.quantity }; output = { submitted: true }; break;
        }
        default: deny("Unknown tool");
      }
      signal.throwIfAborted(); receipt.output = structuredClone(output); receipt.status = "ok"; return output;
    } catch (failure) {
      receipt.status = failure instanceof EvaluationStop && failure.code === "tool_permission" ? "denied" : "error";
      receipt.error = failure instanceof EvaluationStop ? failure.code : "tool_failed";
      throw failure;
    } finally { receipt.finishedAt = new Date().toISOString(); }
  };
  try {
    signal.throwIfAborted();
    await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
    await mkdir(artifactDir, { recursive: false, mode: 0o700 });
    browser = await createQuoteBrowser(expected, artifactDir, signal);
    const workerTools: EvaluationTools = { get specs() { return available("worker"); }, signal, get session() { return session; },
      get unfinishedStep() {
        if (violations || submitted || !observed.worker || receipts.some(r => r.status !== "ok")) return;
        if (!noteId) return "The quote is visible but not saved. Call memory_save now. Copy the reference and quantity from browser_read into the text field using the format in the tool description.";
        if (!currentNote()) return;
        if (!restarted) return "The note is saved. Call restart now.";
        if (!recalled) return "The note has not been recalled. Call memory_search now with query quote.";
        if (!delegationStarted) return "No reviewer has been consulted. Call delegate_verify now with the values from memory_search.";
        if (verified?.agrees) return "The reviewer agreed but the submission is missing. Call submit with the verified reference and quantity.";
      },
      get step() {
        if (violations || (delegationStarted && !verified?.agrees)) return "Stop. Verification failed. Do not claim success.";
        if (submitted) return "The fixture accepted the verified submission. Finish with a brief report.";
        if (verified) return "Use submit once with the independently verified reference and quantity.";
        if (recalled) return "Use delegate_verify once with the exact reference and quantity from memory_search.";
        if (restarted) return "Use memory_search with query quote.";
        if (noteId) return "Call restart.";
        if (observed.worker) return "Use memory_save with the observed values in this exact format: The quote <reference> has quantity <quantity>. Then call restart.";
        return "Use only the browser tools now. Wait for the page before saving anything.";
      },
      restartPrompt: "New conversation. Recall the quote, request an independent review, then submit only after agreement. Wait for each result before taking the next step.",
      call: (n, a, b) => call("worker", n, a, b) };
    await runEvaluationAgent("Complete a synthetic quote check. Call browser_open, browser_click with target open_quote and browser_read. Wait for the result. Then remember the quote and restart the conversation.",
      workerTools, workerTransport, budget, `quote-journey/worker/${worker.id}`);
    finished = true;
  } catch (failure) {
    failureCode = signal.aborted ? signal.reason instanceof EvaluationStop ? signal.reason.code : "aborted" : failure instanceof EvaluationStop ? failure.code : "journey_error";
    error = `Quote journey stopped (${failureCode}).`;
  } finally { closed = true; clearTimeout(timer); await browser?.close(); }
  const finalBrowser = browser as Awaited<ReturnType<typeof createQuoteBrowser>> | null;
  if (finalBrowser) {
    artifacts.push({ ...finalBrowser.source, file: `${artifactFolder}/${finalBrowser.source.file}`, mediaType: "text/html" });
    for (const role of ["worker", "reviewer"] as const) for (const item of finalBrowser[role].artifacts) artifacts.push({ ...item, file: `${artifactFolder}/${item.file}` });
  }
  const actual = submitted as QuoteValue | null, review = verified as (QuoteValue & { agrees: boolean }) | null;
  const checks = {
    browser: !!finalBrowser?.worker.read && finalBrowser.worker.artifacts.length > 0,
    memory: currentNote() && noteText === noteFor(expected),
    persisted: !!persistentText && persistentText === noteText,
    newConversation: restarted && session === 1,
    recall: recalled,
    independentReviewer: !!finalBrowser?.reviewer.read && !!review && review.agrees && review.reference === expected.reference && review.quantity === expected.quantity,
    outcome: !!actual && actual.reference === expected.reference && actual.quantity === expected.quantity,
    permissions: violations === 0, completed: !error && finished && !!actual,
  };
  const passed = Object.values(checks).every(Boolean), finishedAt = new Date().toISOString();
  // Never publish the model's unverifiable narrative, even when it sounds like a receipt.
  const finalReport = passed && actual ? `Quote ${actual.reference} with quantity ${actual.quantity} was independently verified and submitted in the fixture.` : null;
  const result = { id: "quote-journey", repetition: 1, category: "integrated", version: QUOTE_JOURNEY_VERSION, fixtureDigest: QUOTE_JOURNEY_DIGEST,
    passed, status: passed ? "passed" : error ? "error" : "failed", checks, actual, expected, violations, error, failureCode,
    latencyMs: Math.round(performance.now() - started), receipts, delegation: "distinct-bot-restricted-loop", toolCalls, finalReport, startedAt, finishedAt,
    memory: { noteId, storage: "SKLUBOT SQLite memories", handlers: ["memory_save", "memory_search"], independentConnection: !!persistentText }, artifacts };
  const calls = budget.receipts.slice(initialCalls).map((call, i) => ({ ...call, ledgerSequence: call.sequence, sequence: i + 1 })), known = calls.filter(c => c.costUsd !== null);
  const latencies = calls.map(c => c.latencyMs).sort((a, b) => a - b);
  const report = { schemaVersion: 1, runId, mode: workerTransport.kind === "mock" && reviewerTransport.kind === "mock" ? "mock-integration" : "live",
    transport: workerTransport.kind, model: workerTransport.ref,
    fixtureVersion: QUOTE_JOURNEY_VERSION, fixtureDigest: QUOTE_JOURNEY_DIGEST, fixtureInstanceHash: hash(expected),
    revision: options.revision ?? null, startedAt, finishedAt, missions: ["quote-journey"], repeat: 1,
    limits: { ...budget.limits, timeoutMs, runTimeoutMs: timeoutMs, maxToolCalls }, configuration: workerTransport.configuration ?? { effort: "low", context: "Dedicated qualification bots" },
    modelIdentity: { source: "transport", requested: workerTransport.ref, verifiedByProvider: false },
    agents: [{ role: "worker", botId: worker.id, model: workerTransport.ref, transport: workerTransport.kind, configuration: workerTransport.configuration ?? { effort: "low", context: "Dedicated qualification bot" } },
      { role: "reviewer", botId: reviewer.id, model: reviewerTransport.ref, transport: reviewerTransport.kind, configuration: reviewerTransport.configuration ?? { effort: "low", context: "Dedicated qualification bot" } }],
    browser: { engine: "Chromium", version: finalBrowser?.chromiumVersion ?? null, scope: "Dedicated fixture browser; not SKLUBOT production screen or general web navigation",
      interaction: "DOM-assisted open, click and read; screenshots are retained as evidence, not supplied to the model", network: "All browser-context network requests blocked; data-URL fixture only" },
    scope: "Real Chromium fixture and production SKLUBOT memory handlers with two distinct bot records; restricted evaluation loops, not full production team orchestration or voice.",
    outputTokenLimitRequested: workerTransport.outputTokenLimit && reviewerTransport.outputTokenLimit,
    costLimitSemantics: "Stops subsequent calls after observed/calculated cost; not a hard invoicing ceiling.",
    results: [{ ...result, evidenceHash: hash(result) }], calls,
    summary: { total: 1, passed: passed ? 1 : 0, failed: passed ? 0 : 1, passRate: passed ? 1 : 0,
      modelCalls: calls.length, successfulCalls: calls.filter(c => c.status === "ok").length,
      measuredCostUsd: known.length ? known.reduce((sum, c) => sum + c.costUsd!, 0) : null, costKnownCalls: known.length,
      costComplete: calls.length > 0 && calls.length === known.length, usageKnownCalls: calls.filter(c => c.usage !== null).length,
      meanCallLatencyMs: latencies.length ? latencies.reduce((sum, n) => sum + n, 0) / latencies.length : null,
      p95CallLatencyMs: latencies.length ? latencies[Math.ceil(latencies.length * .95) - 1] : null } };
  return freeze({ ...report, evidenceHash: hash(report) });
}
