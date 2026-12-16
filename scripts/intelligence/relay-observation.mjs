/**
 * node --import tsx scripts/intelligence/relay-observation.mjs [--samples=20] [--ocr]
 * node --import tsx scripts/intelligence/relay-observation.mjs --stdin < timings.json
 * For a single device and workload, supply both modes with relative timestamps in ms
 * on one monotonic clock per attempt. Example row in the JSON array:
 * {"mode":"fast","actionMs":0,"frameMs":145,"verifiedMs":336,"reads":1,"jpegBytes":5200}
 * actionMs starts at acknowledgement, frameMs is the returned observation, and verifiedMs
 * is independent confirmation. Keep missing frames and unconfirmed results as null.
 * Do not pass names, transcripts, screenshots or other fields. No file or network output.
 */
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { observeAfterAction, noteObservation, lastObservation, screenDigest } from "../../server/src/agent/post-action-observation.ts";

const round = value => Math.round(value * 100) / 100;
function distribution(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = p => sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null;
  return { n: sorted.length, p50: percentile(0.5), p95: percentile(0.95) };
}

const keys = new Set(["mode", "actionMs", "frameMs", "verifiedMs", "reads", "jpegBytes"]);
const time = v => Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
export function compare(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 10_000) throw Error("Invalid sample count");
  for (const r of rows) {
    if (!r || Object.keys(r).some(k => !keys.has(k)) || !["fast", "normal"].includes(r.mode) ||
        !time(r.actionMs) || ![0, 1, 2].includes(r.reads) || (r.mode === "normal" && r.reads > 1) ||
        !Number.isSafeInteger(r.jpegBytes) || r.jpegBytes < 0 || r.jpegBytes > 16_777_216 ||
        (!r.reads && r.jpegBytes) ||
        (r.frameMs !== null && (!r.reads || !r.jpegBytes || !time(r.frameMs) || r.frameMs < r.actionMs)) ||
        (r.verifiedMs !== null && (!time(r.verifiedMs) || r.frameMs === null || r.verifiedMs < r.frameMs)))
      throw Error("Invalid timing row");
  }
  function report(mode) {
    const group = rows.filter(r => r.mode === mode);
    const frames = group.filter(r => r.frameMs !== null);
    const verified = group.filter(r => r.verifiedMs !== null);
    return {
      attempts: group.length, missingFrames: group.length - frames.length, unverified: group.length - verified.length,
      frameMs: distribution(frames.map(r => r.frameMs - r.actionMs)),
      verifiedMs: distribution(verified.map(r => r.verifiedMs - r.actionMs)),
      reads: group.reduce((n, r) => n + r.reads, 0), jpegBytes: group.reduce((n, r) => n + r.jpegBytes, 0),
    };
  }
  const normal = report("normal"), fast = report("fast");
  if (normal.attempts !== fast.attempts) throw Error("Use equal sample counts for both modes");
  // Never claim a comparative gain from a subset that excludes failures.
  const difference = metric => normal[metric].n === normal.attempts && fast[metric].n === fast.attempts
    ? round(normal[metric].p50 - fast[metric].p50) : null;
  return { normal, fast, normalMinusFastP50Ms: { frame: difference("frameMs"), verified: difference("verifiedMs") } };
}

// Use the actual clock and native waits. Only the screen source and acknowledged action are fixtures.
async function sample(session, mode, changeAfterMs, before, after, check) {
  noteObservation(session, before);
  const baseline = lastObservation(session);
  let reads = 0, jpegBytes = 0;
  const actionMs = performance.now();
  const result = await observeAfterAction({
    current: () => true, fast: mode === "fast", session,
    read: async () => {
      const data = performance.now() - actionMs >= changeAfterMs ? after : before;
      reads++;
      jpegBytes += Buffer.byteLength(data, "base64");
      noteObservation(session, data);
      return data;
    },
    usable: Boolean, changed: data => screenDigest(data) !== baseline,
  });
  const frameMs = result ? performance.now() : null;
  const verifiedMs = result && check && await check(result.value) ? performance.now() : null;
  return { mode, actionMs, frameMs, verifiedMs, reads, jpegBytes };
}

export async function benchmark(samples, ocr) {
  if (!Number.isInteger(samples) || samples < 1 || samples > 100) throw Error("Use 1–100 samples");
  const { default: sharp } = await import("sharp");
  const picture = async text => (await sharp(Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="220"><rect width="900" height="220" fill="white"/>' +
    '<text x="30" y="130" font-family="DejaVu Sans" font-size="80" fill="black">' + text + '</text></svg>'
  )).jpeg({ quality: 70 }).toBuffer()).toString("base64");
  const before = await picture("DRAFT 515"), after = await picture("REPORT 318");
  if (before === after) throw Error("Synthetic fixture unavailable");
  let check;
  if (ocr) {
    const { readWords } = await import("../../server/src/relay-reading-ocr.ts");
    check = async data => {
      const words = await readWords({ width: 900, height: 220, data, at: Date.now(), seq: 1 }, new AbortController().signal, "eng");
      return words.map(w => w.text).join(" ") === "REPORT 318";
    };
  }
  const profiles = [];
  for (const changeAfterMs of [0, 300]) {
    // Each mode observes its own burst, with the same initial image for every action.
    const sessions = { normal: {}, fast: {} };
    const rows = [];
    for (let i = 0; i < samples; i++) {
      for (const mode of i % 2 ? ["normal", "fast"] : ["fast", "normal"])
        rows.push(await sample(sessions[mode], mode, changeAfterMs, before, after, check));
    }
    profiles.push({ changeAfterMs, ...compare(rows) });
  }
  return { source: "synthetic", verification: ocr ? "English OCR of synthetic text only" : "not measured", profiles };
}

async function fromStdin() {
  let payload = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    payload += chunk;
    if (payload.length > 2_000_000) throw Error("Payload too large");
  }
  return { source: "supplied-unverified", ...compare(JSON.parse(payload)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { stdin: { type: "boolean" }, samples: { type: "string" }, ocr: { type: "boolean" } } });
    if (values.stdin && (values.samples !== undefined || values.ocr)) throw Error("Incompatible options");
    const result = values.stdin ? await fromStdin() : await benchmark(Number(values.samples ?? 20), !!values.ocr);
    console.log(JSON.stringify(result, null, 2));
    if (values.ocr && result.profiles.some(p => p.fast.unverified || p.normal.unverified)) process.exitCode = 1;
  } catch {
    // Do not echo raw JSON, parser snippets, unknown fields or provider output.
    console.error("Relay benchmark failed. Check --samples=1..100, --ocr (Tesseract eng), or --stdin (anonymous timing rows).");
    process.exitCode = 1;
  }
}
