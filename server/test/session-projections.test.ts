import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-projections-"));
process.env.SESSION_SECRET = "projections-test-secret-projections-test";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { linesFromMessages, projectTranscript, turnBoundaries, forkAtTurn, toolTimeline } = await import("../src/agent/session-projections.js");
const msg = (role: "user" | "assistant", text: string) => ({ role, content: [{ type: "text" as const, text }] });

test("transcription : budgets respectes, les plus recents gardes, plus anciens d'abord", () => {
  const lines = [
    { who: "User", text: "premier message assez long pour etre coupe" },
    { who: "You", text: "reponse courte" },
    { who: "User", text: "dernier message" },
  ];
  const kept = projectTranscript(lines, { maxMessages: 2, maxCharsPerLine: 10, maxChars: 1000 });
  assert.deepEqual(kept, ["You: reponse c…", "User: dernier m…"]);
  const one = projectTranscript(lines, { maxMessages: 30, maxCharsPerLine: 1500, maxChars: 20 });
  assert.deepEqual(one, [], "un premier (le plus recent) trop long pour le budget ne garde rien");
});

test("frontieres de tours, fork et timeline d'outils", () => {
  const messages = [
    msg("user", "un"),
    { role: "assistant" as const, content: [{ type: "tool_use" as const, id: "c1", name: "web_search", input: {} }] },
    { role: "user" as const, content: [{ type: "tool_result" as const, toolUseId: "c1", content: [{ type: "text" as const, text: "resultat" }] }] },
    msg("assistant", "voici"),
    msg("user", "deux"),
    msg("assistant", "reponse deux"),
  ];
  assert.deepEqual(turnBoundaries(messages), [0, 2, 4]);
  assert.deepEqual(forkAtTurn(messages, 1).map((m) => m.role), ["user", "assistant"]);
  assert.deepEqual(forkAtTurn(messages, 99), messages);
  assert.deepEqual(forkAtTurn(messages, 0), []);
  assert.deepEqual(toolTimeline(messages), [{ id: "c1", tool: "web_search" }]);
  const lines = linesFromMessages(messages);
  assert.equal(lines[0].who, "User");
  assert.equal(lines[1].text, "[tool web_search]");
  assert.match(lines[2].text, /resultat/);
});
