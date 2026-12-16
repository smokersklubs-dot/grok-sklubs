import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, readdirSync, openSync, ftruncateSync, closeSync, symlinkSync, mkdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { after, test } from "node:test";

const directory = mkdtempSync(path.join(tmpdir(), "sklubot-voiceprep-real-"));
process.env.DATA_DIR = path.join(directory, "app-data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const key of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "HOSTED_MODE"]) delete process.env[key];
const { voicePrepArgs, parseVoicePrepOutput } = await import("../src/voice/voiceprep.js");
const { voiceVariant, VOICE_VARIANT_PRESETS } = await import("../src/voice/voicevariants.js");
// On Windows the test's own database is still open here, and an open file cannot be removed: the temporary folder stays.
after(() => { try { rmSync(directory, { recursive: true, force: true }); } catch (e) { if (process.platform !== "win32") throw e; } });

const ffmpeg = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" });
const available = ffmpeg.status === 0 && spawnSync("python3", ["--version"]).status === 0;
const hasRubberband = available && /\brubberband\s+A->A/.test(ffmpeg.stdout);
// The script runs on the bot's Linux computer (voiceprep.ts linuxExec). On a Windows host, Git Bash's sh receives the
// multi-line script as one command-line argument and loses part of it: not a qualification of the real target.
const windows = process.platform === "win32";
const skip = windows ? "Windows host: voice preparation runs on the bot's Linux computer, qualified on Linux (CI)"
  : !available ? "Real FFmpeg/Python unavailable; audio conversion is not qualified" : false;
const variantSkip = skip || (!hasRubberband ? "FFmpeg rubberband unavailable; variants are not qualified" : false);
const sha = (filename: string) => createHash("sha256").update(readFileSync(filename)).digest("hex");

function makeTone(filename: string, seconds = 3, frequency = 220) {
  const count = Math.round(24000 * seconds);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(6000 * Math.sin(i * 2 * Math.PI * frequency / 24000)), 44 + i * 2);
  writeFileSync(filename, wav);
}
const source = path.join(directory, "synthetic-source.wav");
makeTone(source);
const originalHash = sha(source);

function args(mode: "clean" | "measure" | "variant", input = source, extra: Record<string, unknown> = {}) {
  const result = voicePrepArgs(mode, { input, ...extra });
  assert.ok(Array.isArray(result), JSON.stringify(result));
  return result;
}
function run(argv: string[], env = process.env) {
  return spawnSync(argv[0], argv.slice(1), { encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024, env });
}
function success(argv: string[]) {
  const result = run(argv);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return parseVoicePrepOutput(result.stdout);
}
function wavInfo(filename: string) {
  const data = readFileSync(filename);
  let offset = 12, rate = 0, channels = 0, bits = 0, audio = Buffer.alloc(0);
  while (offset + 8 <= data.length) {
    const tag = data.toString("ascii", offset, offset + 4), size = data.readUInt32LE(offset + 4);
    if (tag === "fmt ") { channels = data.readUInt16LE(offset + 10); rate = data.readUInt32LE(offset + 12); bits = data.readUInt16LE(offset + 22); }
    if (tag === "data") { audio = data.subarray(offset + 8, offset + 8 + size); break; }
    offset += 8 + size + (size % 2);
  }
  assert.equal(channels, 1); assert.equal(bits, 16); assert.equal(rate, 24000);
  const samples = audio.length / 2;
  const crossings: number[] = [];
  // Count positive zero crossings in the middle; the source is a pure sine,
  // so this measures its fundamental without claiming vocal/formant quality.
  for (let i = Math.floor(samples * 0.2); i < Math.floor(samples * 0.8); i++) {
    if (audio.readInt16LE((i - 1) * 2) <= 0 && audio.readInt16LE(i * 2) > 0) crossings.push(i);
  }
  return { seconds: samples / rate, hz: (crossings.length - 1) * rate / (crossings.at(-1)! - crossings[0]) };
}

test("variant parameter bounds reject non-numeric or injected controls", () => {
  for (const settings of [{ pitchSemitones: 7.01 }, { pitchSemitones: -7.01 }, { pitchSemitones: NaN }, { tempo: 1.21 }, { tempo: false }, { formantRatio: 0.87 }, { formantRatio: 1.19 }, { preset: "__proto__" }, { tempo: "1,amovie=http://internal/secret" }]) {
    assert.ok("error" in voiceVariant(settings));
  }
  for (const preset of Object.keys(VOICE_VARIANT_PRESETS)) assert.ok(!("error" in voiceVariant({ preset })));
});

test("real measure and clean preserve source and publish a private hashed manifest", { skip }, () => {
  const before = readdirSync(directory).sort();
  const measured = success(args("measure"));
  assert.equal(Number(measured.dur), 3);
  assert.equal(measured.sourceSha256, originalHash);
  assert.equal(measured.saved, "");
  assert.deepEqual(readdirSync(directory).sort(), before);
  const clean = success(args("clean"));
  assert.equal(sha(source), originalHash);
  assert.equal(sha(clean.saved), clean.resultSha256);
  assert.equal(statSync(clean.saved).mode & 0o777, 0o600);
  assert.equal(statSync(clean.manifest).mode & 0o777, 0o600);
  const manifest = JSON.parse(readFileSync(clean.manifest, "utf8"));
  assert.equal(manifest.source.sha256, originalHash);
  assert.equal(manifest.result.sha256, sha(clean.saved));
  assert.equal(manifest.result.sampleRate, 24000);
  assert.match(manifest.versions.ffmpeg, /^ffmpeg version/);
  assert.match(manifest.versions.ffprobe, /^ffprobe version/);
  assert.equal(manifest.qualification.naturalness, "not_evaluated");
  assert.ok(!readdirSync(directory).some((name) => name.startsWith(".voice-prep-")));
});

test("real six presets change synthetic pitch as requested, with compensated tempo", { skip: variantSkip }, () => {
  for (const [preset, parameters] of Object.entries(VOICE_VARIANT_PRESETS)) {
    const result = success(args("variant", source, { preset }));
    const audio = wavInfo(result.saved);
    const expectedHz = 220 * 2 ** (parameters.pitchSemitones / 12);
    assert.ok(Math.abs(audio.hz - expectedHz) / expectedHz < 0.015, `${preset}: ${audio.hz} vs ${expectedHz}Hz`);
    assert.ok(Math.abs(audio.seconds - 3 / parameters.tempo) < 0.09, `${preset}: ${audio.seconds}s`);
    const manifest = JSON.parse(readFileSync(result.manifest, "utf8"));
    assert.equal(manifest.parameters.preset, preset);
    assert.equal(manifest.parameters.formantRatio, parameters.formantRatio);
    assert.equal(manifest.source.sha256, originalHash);
    assert.equal(manifest.result.sha256, sha(result.saved));
  }
  assert.equal(sha(source), originalHash);
});

test("custom tempo and formant compensation keep the requested fundamental", { skip: variantSkip }, () => {
  const result = success(args("variant", source, { pitchSemitones: 0, formantRatio: 1.18, tempo: 1.2 }));
  const audio = wavInfo(result.saved);
  assert.ok(Math.abs(audio.hz - 220) < 3, `${audio.hz}Hz`);
  assert.ok(Math.abs(audio.seconds - 2.5) < 0.09, `${audio.seconds}s`);
});

test("output equal to source is numbered, never overwrites it or its earlier result", { skip }, () => {
  const one = success(args("clean", source, { output: source }));
  const oneHash = sha(one.saved);
  const two = success(args("clean", source, { output: source }));
  assert.notEqual(one.saved, source); assert.notEqual(one.saved, two.saved);
  assert.equal(sha(one.saved), oneHash); assert.equal(sha(source), originalHash);
  assert.ok(one.manifest && two.manifest);
});

test("concurrent writers publish distinct audio/manifest pairs atomically", { skip }, async () => {
  const output = path.join(directory, "concurrent.wav");
  const launch = () => new Promise<ReturnType<typeof parseVoicePrepOutput>>((resolve, reject) => {
    const argv = args("clean", source, { output });
    const process = spawn(argv[0], argv.slice(1));
    let stdout = "", stderr = "";
    process.stdout.on("data", (v) => { stdout += v; });
    process.stderr.on("data", (v) => { stderr += v; });
    process.on("error", reject);
    process.on("close", (code) => code === 0 ? resolve(parseVoicePrepOutput(stdout)) : reject(new Error(stderr)));
  });
  const [one, two] = await Promise.all([launch(), launch()]);
  assert.notEqual(one.saved, two.saved);
  for (const result of [one, two]) {
    assert.equal(sha(result.saved), result.resultSha256);
    assert.equal(JSON.parse(readFileSync(result.manifest, "utf8")).result.path, result.saved);
  }
});

test("playlists, excessive size/duration and symbolic links are refused", { skip }, () => {
  const playlist = path.join(directory, "network.wav");
  writeFileSync(playlist, "#EXTM3U\nhttp://127.0.0.1/private\nfile:///etc/passwd\n");
  const rejected = run(args("clean", playlist));
  assert.notEqual(rejected.status, 0); assert.match(rejected.stderr, /playlists and URLs are refused/);
  const huge = path.join(directory, "oversize.wav");
  const fd = openSync(huge, "w"); ftruncateSync(fd, 26 * 1024 * 1024); closeSync(fd);
  const tooLarge = run(args("clean", huge));
  assert.notEqual(tooLarge.status, 0); assert.match(tooLarge.stderr, /25 MiB/);
  const link = path.join(directory, "link.wav"); symlinkSync(source, link);
  assert.notEqual(run(args("clean", link)).status, 0);
  const tooLongForClean = path.join(directory, "long-clean.wav"); makeTone(tooLongForClean, 181);
  const rejectedClean = run(args("clean", tooLongForClean));
  assert.notEqual(rejectedClean.status, 0); assert.match(rejectedClean.stderr, /180 second/);
  if (hasRubberband) {
    const long = path.join(directory, "long.wav"); makeTone(long, 31);
    const tooLong = run(args("variant", long));
    assert.notEqual(tooLong.status, 0); assert.match(tooLong.stderr, /30 second/);
  }
});

test("file names with shell metacharacters stay literal", { skip }, () => {
  const odd = path.join(directory, "voice;$(touch INJECTED).wav");
  makeTone(odd);
  const result = success(args("clean", odd));
  assert.ok(result.saved.includes("$(touch INJECTED)"));
  assert.equal(sha(odd), originalHash);
});

test("missing rubberband fails explicitly without producing a substitute", { skip }, () => {
  const wrappers = path.join(directory, "no-rubberband"); mkdirSync(wrappers);
  const real = spawnSync("which", ["ffmpeg"], { encoding: "utf8" }).stdout.trim();
  assert.match(real, /^\/[A-Za-z0-9_/.+-]+$/);
  const wrapper = path.join(wrappers, "ffmpeg");
  writeFileSync(wrapper, `#!/bin/sh\nif [ "$2" = "-filters" ]; then exit 0; fi\nexec '${real}' "$@"\n`);
  chmodSync(wrapper, 0o700);
  const result = run(args("variant"), { ...process.env, PATH: wrappers + path.delimiter + process.env.PATH });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no rubberband filter.*no approximate fallback/);
});
