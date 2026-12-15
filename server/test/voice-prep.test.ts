import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Internal voice preparation (voice/voiceprep.ts): clean/measure audio on the bot's computer with ffmpeg,
// original untouched, loudness reported. The runner is faked (no Docker in tests) and argv is checked.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-voiceprep-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "HOSTED_MODE"]) delete process.env[k];

const { voicePrepArgs, parseVoicePrepOutput, setVoicePrepRunner, voicePrepTools } = await import("../src/voice/voiceprep.js");

const seen: string[][] = [];
let failNext = false;
setVoicePrepRunner(async (_botId, _userId, argv) => {
  seen.push(argv);
  if (failNext) return { code: 21, stdout: "", stderr: "There is no file at x.", timedOut: false };
  const mode = argv[4];
  const base = mode === "measure"
    ? `DUR 12.30\nIN_LUFS -27.4\nSOURCE_SHA256 ${"a".repeat(64)}\nMEASURED ~/files/note.webm\n`
    : `DUR 12.30\nIN_LUFS -27.4\nOUT_LUFS -16.2\nOUT_DUR 12.1\nSOURCE_SHA256 ${"a".repeat(64)}\nRESULT_SHA256 ${"b".repeat(64)}\nSAVED /root/files/note-clean.wav\nMANIFEST /root/files/note-clean.wav.voice.json\nSIZE 588000\n`;
  return { code: 0, stdout: base, stderr: "", timedOut: false };
});
const ctx = { bot: { id: "b1" }, user: { id: "u1" }, signal: new AbortController().signal } as any;
const tool = voicePrepTools.find((t) => t.spec.name === "voice_prep")!;

test("args and output parsing", () => {
  assert.equal(voicePrepArgs("clean", { input: "" }) && "error" in (voicePrepArgs("clean", { input: "" }) as any), true);
  assert.ok("error" in voicePrepArgs("clean", { input: "a\nb.wav" }));
  const ok = voicePrepArgs("clean", { input: "~/files/note.webm" });
  assert.ok(Array.isArray(ok) && ok[4] === "clean" && ok[5] === "~/files/note.webm");
  const parsed = parseVoicePrepOutput("DUR 1.5\nIN_LUFS -27.4\nOUT_LUFS -16.2\nSAVED /root/x.wav\nSIZE 42\n");
  assert.deepEqual(parsed, { inLufs: "-27.4", outLufs: "-16.2", dur: "1.5", outDur: "", saved: "/root/x.wav", manifest: "", sourceSha256: "", resultSha256: "", size: 42 });
});

test("clean and measure through the tool, with the mode passed to ffmpeg", async () => {
  const cleaned = await tool.run({ action: "clean", input: "~/files/note.webm" }, ctx);
  assert.equal(cleaned.isError, undefined);
  assert.match(String(cleaned.content), /note-clean\.wav/);
  assert.match(String(cleaned.content), /-27\.4 LUFS before, -16\.2 LUFS after/);
  assert.equal(seen.at(-1)?.[4], "clean");

  const measured = await tool.run({ action: "measure", input: "~/files/note.webm" }, ctx);
  assert.equal(measured.isError, undefined);
  assert.match(String(measured.content), /12\.30 s.*-27\.4 LUFS/);
  assert.equal(seen.at(-1)?.[4], "measure");
});

test("variant is exposed by the existing native tool and its values stay in argv", async () => {
  const result = await tool.run({ action: "variant", input: "~/files/voice.wav", preset: "femsoft", pitchSemitones: 2.5 }, ctx);
  assert.equal(result.isError, undefined);
  assert.match(String(result.content), /require listening/);
  assert.equal(seen.at(-1)?.[4], "variant");
  const settings = JSON.parse(seen.at(-1)![7]);
  assert.equal(settings.pitchSemitones, 2.5);
  assert.equal(settings.preset, "femsoft");
  assert.ok("error" in voicePrepArgs("variant", { input: "a.wav", pitchSemitones: "1;touch /tmp/injected" }));
});

test("failures surface as tool errors, bad actions refused", async () => {
  failNext = true;
  const failed = await tool.run({ action: "clean", input: "~/files/x.wav" }, ctx);
  assert.equal(failed.isError, true);
  assert.match(String(failed.content), /no file at x/);
  failNext = false;
  const bad = await tool.run({ action: "warp", input: "~/files/x.wav" }, ctx);
  assert.equal(bad.isError, true);
});
