import { computerKind, workspaceOf } from "../computer.js";
import { linuxExec } from "../linux.js";
import { clip } from "../store.js";
import type { BuiltinTool, ToolOutput } from "../agent/tools.js";
import { VOICE_VARIANT_PRESETS, voiceVariant } from "./voicevariants.js";

/** A closed script on the account's existing bot computer. Values travel only in
 * argv. No model, network audio, external provider or additional dependency.
 * Python stdlib handles private manifests/hashes and invokes FFmpeg without shell.
 */
export const VOICE_PREP_SCRIPT = String.raw`set -eu
umask 077
for dependency in ffmpeg ffprobe python3 ln; do
  command -v "$dependency" >/dev/null 2>&1 || { echo "$dependency is required in the bot computer image." >&2; exit 20; }
done
tmpdir=$(mktemp -d /tmp/sklubot-voiceprep.XXXXXX)
trap 'rm -rf -- "$tmpdir"' 0
trap 'exit 130' INT
trap 'exit 143' HUP TERM
python3 - "$tmpdir" "$@" <<'SKLUBOT_VOICE_PY'
import datetime, hashlib, json, math, os, re, stat, subprocess, sys, tempfile, wave
from pathlib import Path

work, mode, source_arg, output_arg, settings_arg = sys.argv[1:]
work = Path(work)
MAX_BYTES = 25 * 1024 * 1024
RATE = 24000
FORMATS = "wav,flac,mp3,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,s16le"
BASE = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", "-max_alloc", "33554432", "-threads", "1", "-filter_threads", "1"]
GUARD = ["-protocol_whitelist", "pipe", "-format_whitelist", FORMATS]
CLEAN = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.95"


def fail(message):
    raise ValueError(message)


def path_of(value):
    if not value or any(ord(c) < 32 or ord(c) == 127 for c in value):
        fail("A path must be a non-empty single line without control characters.")
    if value.startswith("~/"):
        return Path("/root") / value[2:]
    path = Path(value)
    return path if path.is_absolute() else Path("/root") / path


def checked(args, *, source=None, output=None, timeout=30):
    result = subprocess.run(args, stdin=source, stdout=output if output is not None else subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=timeout, check=False)
    if result.returncode:
        fail("Audio command failed: " + result.stderr.decode(errors="replace")[-600:])
    return result


def hash_regular(path, copy_to=None):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
            fail("Use a regular audio file no larger than 25 MiB (symlinks are refused).")
        total, digest = 0, hashlib.sha256()
        while True:
            chunk = source.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_BYTES:
                fail("Audio grew beyond the 25 MiB limit.")
            digest.update(chunk)
            if copy_to is not None:
                copy_to.write(chunk)
    if total == 0:
        fail("The audio file is empty.")
    return digest.hexdigest(), total


def format_of(path):
    with path.open("rb") as stream:
        header = stream.read(32)
    if header[:4] == b"RIFF" and header[8:12] == b"WAVE": return "wav"
    if header.startswith(b"fLaC"): return "flac"
    if header.startswith(b"OggS"): return "ogg"
    if header.startswith(b"ID3") or len(header) >= 2 and header[0] == 255 and header[1] & 0xE0 == 0xE0: return "mp3"
    if header.startswith(b"\x1aE\xdf\xa3"): return "matroska"
    if header[4:8] == b"ftyp": return "mov"
    fail("Unsupported audio. Use standalone WAV, FLAC, MP3, Ogg, WebM or M4A; playlists and URLs are refused.")


def measure(path, fmt):
    args = BASE + GUARD + ["-f", fmt]
    if fmt == "s16le": args += ["-ar", str(RATE), "-ac", "1"]
    args += ["-i", "pipe:0", "-map", "0:a:0", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"]
    # Loudnorm's JSON is an info log, therefore this invocation needs info verbosity.
    args[args.index("-loglevel") + 1] = "info"
    with path.open("rb") as stream:
        result = checked(args, source=stream, timeout=40)
    match = re.search(r'\{\s*"input_i"[\s\S]*?\}', result.stderr.decode(errors="replace"))
    if not match: fail("FFmpeg did not return a loudness measurement.")
    data = json.loads(match.group(0))
    return {"integratedLufs": data["input_i"], "truePeakDb": data["input_tp"]}


def variant_settings():
    data = json.loads(settings_arg)
    for key, low, high in [("pitchSemitones", -7, 7), ("formantRatio", .88, 1.18), ("tempo", .8, 1.2)]:
        value = data.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
            fail("Invalid voice variant " + key)
    if data.get("preset") not in ["mascdeep", "mascwarm", "neutral", "femsoft", "fembright", "narrator"]:
        fail("Invalid voice variant preset.")
    # Only numbers and this exact filter grammar can cross into FFmpeg.
    if not re.fullmatch(r"aresample=24000,asetrate=\d+,aresample=24000,rubberband=tempo=\d+\.\d{9}:pitch=\d+\.\d{9}:formant=preserved:pitchq=quality,alimiter=limit=0\.95", data.get("filter", "")):
        fail("Invalid voice variant filter.")
    rate = math.floor(24000 * data["formantRatio"] + .5)
    ratio = rate / 24000
    expected = "aresample=24000,asetrate=%d,aresample=24000,rubberband=tempo=%.9f:pitch=%.9f:formant=preserved:pitchq=quality,alimiter=limit=0.95" % (rate, data["tempo"] / ratio, 2 ** (data["pitchSemitones"] / 12) / ratio)
    if data["filter"] != expected: fail("Variant filter does not match its provenance parameters.")
    filters = checked(["ffmpeg", "-hide_banner", "-filters"]).stdout.decode(errors="replace")
    if not re.search(r"\brubberband\s+A->A", filters):
        fail("This FFmpeg build has no rubberband filter. Rebuild the desktop image with librubberband; no approximate fallback was used.")
    return data


def main():
    if mode not in ["clean", "measure", "variant"]: fail("Unknown voice preparation action.")
    settings = variant_settings() if mode == "variant" else None
    limit_seconds = 30 if mode == "variant" else 180
    source = path_of(source_arg)
    captured = work / "source.bin"
    with captured.open("wb") as copied:
        source_hash, source_size = hash_regular(source, copied)
    fmt = format_of(captured)
    with captured.open("rb") as stream:
        probed = checked(["ffprobe", "-v", "error", *GUARD, "-f", fmt, "-i", "pipe:0", "-select_streams", "a:0", "-show_entries", "format=duration:stream=codec_type,sample_rate,channels", "-of", "json"], source=stream, timeout=15)
    info = json.loads(probed.stdout)
    if not info.get("streams"): fail("The file contains no audio stream.")
    reported = info.get("format", {}).get("duration")
    if reported and float(reported) > limit_seconds + .01:
        fail("Audio exceeds the %d second limit for %s." % (limit_seconds, mode))
    decoded = work / "decoded.pcm"
    with captured.open("rb") as stream, decoded.open("wb") as output:
        checked(BASE + GUARD + ["-f", fmt, "-i", "pipe:0", "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", str(limit_seconds + .25), "-ar", str(RATE), "-ac", "1", "-f", "s16le", "pipe:1"], source=stream, output=output, timeout=75)
    duration = decoded.stat().st_size / (RATE * 2)
    if not 0 < duration <= limit_seconds + .001:
        fail("Decoded audio must last at most %d seconds for %s." % (limit_seconds, mode))
    before = measure(decoded, "s16le")
    print("DUR %.6f" % duration)
    print("IN_LUFS " + before["integratedLufs"])
    print("SOURCE_SHA256 " + source_hash)
    if mode == "measure":
        if hash_regular(source)[0] != source_hash: fail("The source changed during measurement.")
        print("MEASURED " + str(source))
        return
    target = path_of(output_arg) if output_arg else source.with_name(source.stem + ("-" + settings["preset"] if settings else "-clean") + ".wav")
    if target.suffix.lower() != ".wav": fail("The output must have a .wav extension.")
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Render on the output filesystem, then use an atomic non-overwriting hard link.
    with tempfile.TemporaryDirectory(prefix=".voice-prep-", dir=target.parent) as render_dir:
        rendered = Path(render_dir) / "render.wav"
        effect = settings["filter"] if settings else CLEAN
        output_limit = limit_seconds / (settings["tempo"] if settings else 1) + 1
        with decoded.open("rb") as stream:
            checked(BASE + GUARD + ["-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", "-af", effect, "-t", str(output_limit), "-ar", str(RATE), "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "-y", str(rendered)], source=stream, timeout=90)
        with wave.open(str(rendered), "rb") as wav:
            if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (RATE, 1, 2): fail("Unexpected generated audio format.")
            result_duration = wav.getnframes() / RATE
        if not 0 < result_duration <= output_limit: fail("Invalid generated audio duration.")
        result_hash, result_size = hash_regular(rendered)
        after = measure(rendered, "wav")
        if hash_regular(source)[0] != source_hash: fail("The source changed during processing; no result was published.")
        versions = {name: checked([name, "-version"]).stdout.decode(errors="replace").splitlines()[0] for name in ["ffmpeg", "ffprobe"]}
        versions["python"] = sys.version.split()[0]
        for number in range(10000):
            final = target if number == 0 else target.with_name(target.stem + "-" + str(number) + target.suffix)
            manifest = final.with_name(final.name + ".voice.json")
            if os.path.lexists(manifest): continue
            linked = subprocess.run(["ln", "-T", "--", str(rendered), str(final)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=5)
            if linked.returncode:
                if os.path.lexists(final): continue
                fail("The generated file could not be published without overwriting an existing file.")
            try:
                record = {"schemaVersion": 1, "tool": "voice_prep", "action": mode,
                          "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                          "source": {"path": str(source), "sha256": source_hash, "bytes": source_size, "durationSeconds": duration},
                          "result": {"path": str(final), "sha256": result_hash, "bytes": result_size, "durationSeconds": result_duration, "sampleRate": RATE, "channels": 1, "encoding": "pcm_s16le"},
                          "parameters": settings or {"targetLufs": -16, "truePeakDb": -1.5, "filter": CLEAN},
                          "measurements": {"beforeMono24k": before, "after": after}, "versions": versions,
                          "qualification": {"naturalness": "not_evaluated", "speakerIdentity": "not_evaluated", "formantMethod": "resampling_approximation" if settings else None}}
                tmp_manifest = Path(render_dir) / "manifest.json"
                tmp_manifest.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                done = subprocess.run(["ln", "-T", "--", str(tmp_manifest), str(manifest)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=5)
                if done.returncode:
                    final.unlink()
                    if os.path.lexists(manifest): continue
                    fail("The private voice manifest could not be published.")
            except BaseException:
                # Only this invocation's new hard link is rolled back; the source is never edited.
                if final.exists() and os.stat(final).st_ino == os.stat(rendered).st_ino: final.unlink()
                raise
            print("OUT_LUFS " + after["integratedLufs"])
            print("OUT_DUR %.6f" % result_duration)
            print("SAVED " + str(final))
            print("MANIFEST " + str(manifest))
            print("RESULT_SHA256 " + result_hash)
            print("SIZE " + str(result_size))
            return
        fail("Too many existing output names; choose another output path.")

try:
    main()
except Exception as exc:
    print(str(exc)[:900], file=sys.stderr)
    sys.exit(22)
SKLUBOT_VOICE_PY
`;

export type VoicePrepMode = "clean" | "measure" | "variant";
type PrepInput = { input: string; output?: string; preset?: unknown; pitchSemitones?: unknown; formantRatio?: unknown; tempo?: unknown };
/** `sh -c SCRIPT sh mode input output settingsJSON` — never interpolate paths or user values into code. */
export function voicePrepArgs(mode: VoicePrepMode, a: PrepInput): string[] | { error: string } {
  const input = String(a.input ?? "").trim();
  const output = String(a.output ?? "").trim();
  if (!input) return { error: "Give the path of the audio file." };
  if (/[\x00-\x1f\x7f]/.test(input + output)) return { error: "A path must be one line without control characters." };
  if (mode !== "clean" && mode !== "measure" && mode !== "variant") return { error: "Unknown preparation action." };
  const settings = mode === "variant" ? voiceVariant(a) : null;
  if (settings && "error" in settings) return settings;
  return ["sh", "-c", VOICE_PREP_SCRIPT, "sh", mode, input, output, JSON.stringify(settings)];
}

export function parseVoicePrepOutput(stdout: string) {
  const line = (re: RegExp) => re.exec(stdout)?.[1] ?? "";
  return {
    inLufs: line(/^IN_LUFS (.+)$/m), outLufs: line(/^OUT_LUFS (.+)$/m), dur: line(/^DUR (.+)$/m),
    outDur: line(/^OUT_DUR (.+)$/m), saved: line(/^SAVED (.+)$/m), manifest: line(/^MANIFEST (.+)$/m),
    sourceSha256: line(/^SOURCE_SHA256 ([a-f0-9]{64})$/m), resultSha256: line(/^RESULT_SHA256 ([a-f0-9]{64})$/m),
    size: Number(line(/^SIZE (\d+)$/m) || 0),
  };
}

const home = (p: string) => p.replace(/^\/root\//, "~/");
type Runner = (botId: string, userId: string, argv: string[], timeoutSec: number, signal?: AbortSignal) => Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>;
const realRunner: Runner = (botId, userId, argv, timeoutSec, signal) => linuxExec(botId, userId, workspaceOf(botId), argv, timeoutSec, { signal, maxBytes: 200_000 });
let runner = realRunner;
export const setVoicePrepRunner = (fn: Runner | null) => { runner = fn ?? realRunner; };

type Ctx = { bot: { id: string }; user: { id: string }; signal: AbortSignal };
async function runPrep(mode: VoicePrepMode, a: Record<string, any>, c: Ctx) {
  const argv = voicePrepArgs(mode, { input: a.input, output: a.output, preset: a.preset, pitchSemitones: a.pitchSemitones, formantRatio: a.formantRatio, tempo: a.tempo });
  if (!Array.isArray(argv)) return { error: argv.error };
  const timeoutSec = 300;
  const r = await runner(c.bot.id, c.user.id, argv, timeoutSec, c.signal);
  if (r.timedOut) return { error: `Audio preparation exceeded ${timeoutSec} s and was stopped.` };
  if (r.code !== 0) return { error: clip(r.stderr.trim() || `failed (exit ${r.code})`, 900) };
  const out = parseVoicePrepOutput(r.stdout);
  if (!out.inLufs || !out.sourceSha256) return { error: "Audio preparation returned no measurement or source fingerprint." };
  if (mode !== "measure" && (!out.saved || !out.manifest || !out.resultSha256)) return { error: "Audio preparation returned no verified file and private manifest." };
  return out;
}

const str = (description: string) => ({ type: "string", description });
const PATH_HINT = "Audio path on your bot computer, e.g. ~/files/voice-note.webm. Max 25 MiB; standalone WAV/FLAC/MP3/Ogg/WebM/M4A only.";
export const voicePrepTools: BuiltinTool[] = [{
  spec: {
    name: "voice_prep",
    description: 'Prepare audio locally on your computer. "clean" trims end silence, removes rumble and normalizes to -16 LUFS in a new mono24kHz WAV; "measure" reports duration/mono loudness without publishing a file (180s maximum). "variant" makes a pitch/formant/tempo candidate from an authorized clean source (30s maximum), with six starting presets and numeric adjustments. Variants require FFmpeg rubberband; no fake fallback. Each output has a private JSON manifest with parameters, versions and source/result SHA256; originals are preserved, existing output names get a number. Presets are candidates to audition, not guaranteed gender/naturalness, learned speakers or model training.',
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["clean", "measure", "variant"] },
        input: str(PATH_HINT), output: str("Optional output .wav path; existing files are never overwritten"),
        preset: { type: "string", enum: Object.keys(VOICE_VARIANT_PRESETS), description: "Starting candidate for variant; neutral by default. Names are listening targets, not quality guarantees." },
        pitchSemitones: { type: "number", minimum: -7, maximum: 7 },
        formantRatio: { type: "number", minimum: 0.88, maximum: 1.18, description: "Approximate spectral/formant adjustment via resampling, to audition on the real voice" },
        tempo: { type: "number", minimum: 0.8, maximum: 1.2 },
      },
      required: ["action", "input"],
    },
  },
  activity: "saving", label: "Preparing audio", group: "files", sensitive: true, audited: true,
  detail: (a) => String(a.input ?? "").split("/").pop(),
  async run(a: Record<string, any>, c): Promise<ToolOutput> {
    if (!["clean", "measure", "variant"].includes(a.action)) return { content: 'action must be "clean", "measure" or "variant".', isError: true, summary: "nothing prepared" };
    const r = await runPrep(a.action, a, c);
    if ("error" in r) return { content: r.error!, isError: true, summary: "not prepared" };
    if (a.action === "measure") return { content: `${String(a.input).split("/").pop()}: duration ${r.dur} s, mono24kHz loudness ${r.inLufs} LUFS. Source SHA256: ${r.sourceSha256}.`, summary: `${r.inLufs} LUFS` };
    return {
      content: `${a.action === "variant" ? "Voice candidate prepared; naturalness, formants and perceived gender require listening." : "Cleaned."} Saved as ${home(r.saved)} (${r.size} bytes). Loudness: ${r.inLufs} LUFS before, ${r.outLufs} LUFS after; duration ${r.dur} s before, ${r.outDur} s after. Private manifest: ${home(r.manifest)}. Source SHA256: ${r.sourceSha256}; result SHA256: ${r.resultSha256}.`,
      summary: home(r.saved).split("/").pop(),
    };
  },
}];

export const voicePrepAvailable = () => computerKind() === "linux";
