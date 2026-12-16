import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Video breakdown (videobreakdown.ts, idea from rea-video): ffmpeg scene detection + one frame per shot +
// VIDEO.md skeleton on the bot's computer. The runner is faked; argv and output parsing are checked here.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-videobreak-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "HOSTED_MODE"]) delete process.env[k];

const { videoBreakdownArgs, parseBreakdownOutput, setVideoBreakdownRunner, videoBreakdownTool } = await import("../src/videobreakdown.js");

const seen: string[][] = [];
let failNext = false;
setVideoBreakdownRunner(async (_botId, _userId, argv) => {
  seen.push(argv);
  if (failNext) return { code: 21, stdout: "", stderr: "There is no file at x.", timedOut: false };
  const stdout = [
    "DUR 12.500",
    "SHOT 1 0 2.500 /root/files/pub-breakdown/frames/shot-001.jpg",
    "SHOT 2 2.500 7.000 /root/files/pub-breakdown/frames/shot-002.jpg",
    "SHOT 3 7.000 12.500 /root/files/pub-breakdown/frames/shot-003.jpg",
    "SHOTS 3",
    "DIR /root/files/pub-breakdown",
    "VIDEO /root/files/pub-breakdown/VIDEO.md",
    "",
  ].join("\n");
  return { code: 0, stdout, stderr: "", timedOut: false };
});
const ctx = { bot: { id: "b1" }, user: { id: "u1" }, signal: new AbortController().signal } as any;

test("args validation and output parsing", () => {
  assert.ok("error" in videoBreakdownArgs({ input: "" }));
  assert.ok("error" in videoBreakdownArgs({ input: "~/files/pub.txt" }), "non-video refused");
  assert.ok("error" in videoBreakdownArgs({ input: "~/files/pub.mp4\nrm" }), "newline refused");
  const ok = videoBreakdownArgs({ input: "~/files/pub.mp4" });
  assert.ok(Array.isArray(ok) && ok[4] === "~/files/pub.mp4");
  const parsed = parseBreakdownOutput("DUR 12.500\nSHOT 1 0 2.5 /root/f/shot-001.jpg\nSHOT 2 2.5 12.5 /root/f/shot-002.jpg\nSHOTS 2\nDIR /root/f\nVIDEO /root/f/VIDEO.md\n");
  assert.equal(parsed.dur, "12.500");
  assert.deepEqual(parsed.shots, [
    { index: 1, start: 0, end: 2.5, frame: "/root/f/shot-001.jpg" },
    { index: 2, start: 2.5, end: 12.5, frame: "/root/f/shot-002.jpg" },
  ]);
  assert.equal(parsed.video, "/root/f/VIDEO.md");
});

test("the tool reports the shots and the VIDEO.md path; failures surface as errors", async () => {
  const tool = videoBreakdownTool;
  const out = await tool.run({ input: "~/files/pub.mp4" }, ctx);
  assert.equal(out.isError, undefined);
  const text = Array.isArray(out.content) ? out.content[0].text : out.content;
  assert.match(String(text), /3 shot\(s\)/);
  assert.match(String(text), /VIDEO\.md/);
  assert.match(String(text), /#3 7\.0s/, "every shot is listed with its start time");
  assert.equal(seen.at(-1)?.[4], "~/files/pub.mp4");

  failNext = true;
  const failed = await tool.run({ input: "~/files/pub.mp4" }, ctx);
  assert.equal(failed.isError, true);
  assert.match(String(failed.content), /no file at x/);
  failNext = false;

  const badExt = await tool.run({ input: "~/files/pub.txt" }, ctx);
  assert.equal(badExt.isError, true);
});
