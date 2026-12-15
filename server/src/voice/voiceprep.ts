import { computerKind, workspaceOf } from "../computer.js";
import { linuxExec } from "../linux.js";
import { clip } from "../store.js";
import type { BuiltinTool, ToolOutput } from "../agent/tools.js";

/**
 * Internal voice preparation (« atelier voix » interne): clean and measure audio files on the bot's own Linux
 * computer with ffmpeg (bundled in the desktop image), the same posture as office.ts (LibreOffice): one closed
 * sh script, every value an argument, the original file never touched, the result a NEW file.
 *  - "clean": trim leading/trailing silence, high-pass rumble, single-pass loudnorm (-16 LUFS, true-peak -1.5)
 *    + limiter, resampled to 24 kHz mono WAV — the reference shape a voice clone wants (and a voice-over that
 *    sits at a consistent level).
 *  - "measure": loudness/duration report only (integrated LUFS, true peak, duration), no file written.
 * Runs inside a bot turn, so it can be scheduled like any other work (a routine that cleans the day's voice
 * notes or studio takes in the background, results waiting in the bot's files).
 * The OmniVoice sidecar applies the same clean chain to clone references at registration
 * (docker/omnivoice/server.py), so clones are made from prepared audio either way.
 */

export const VOICE_PREP_SCRIPT = `set -u
mode="$1"; in="$2"; out="$3"
command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg is not installed on this computer: the server's desktop image provides it (rebuild the desktop image)." >&2; exit 20; }
case "$in" in "~/"*) in="/root/\${in#"~/"}";; /*) ;; *) in="/root/$in";; esac
[ -f "$in" ] || { echo "There is no file at $in." >&2; exit 21; }
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 -- "$in" 2>/dev/null || echo "?")
echo "DUR $dur"
measure() {
  ffmpeg -hide_banner -i "$1" -vn -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null - > /dev/null 2> "$2" || true
  grep '"input_i"' "$2" | head -1 | sed 's/.*: "//; s/".*//'
}
echo "IN_LUFS $(measure "$in" /tmp/vp-before.txt)"
if [ "$mode" = measure ]; then echo "MEASURED $in"; exit 0; fi
case "$out" in "") ;; "~/"*) out="/root/\${out#"~/"}";; /*) ;; *) out="/root/$out";; esac
if [ -z "$out" ]; then dir=$(dirname -- "$in"); base=$(basename -- "$in"); stem="\${base%.*}"; out="$dir/$stem-clean.wav"; fi
mkdir -p "$(dirname -- "$out")"
final="$out"; n=1
while [ -e "$final" ]; do final="\${out%.*}-$n.\${out##*.}"; n=$((n+1)); done
ffmpeg -y -hide_banner -loglevel error -i "$in" -af "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.95" -ar 24000 -ac 1 "$final" || exit 22
echo "OUT_LUFS $(measure "$final" /tmp/vp-after.txt)"
echo "SAVED $final"
echo "SIZE $(wc -c < "$final")"
`;

/** The argument list for one preparation (exported for tests): `sh -c VOICE_PREP_SCRIPT sh mode input output`. */
export function voicePrepArgs(mode: "clean" | "measure", a: { input: string; output?: string }): string[] | { error: string } {
  const input = String(a.input ?? "").trim();
  if (!input) return { error: "Give the path of the audio file." };
  if (/[\0\n]/.test(input) || /[\0\n]/.test(String(a.output ?? ""))) return { error: "A path must be one line." };
  return ["sh", "-c", VOICE_PREP_SCRIPT, "sh", mode, input, String(a.output ?? "").trim()];
}

/** What the script printed: before/after integrated loudness, duration, saved file and size. */
export function parseVoicePrepOutput(stdout: string): { inLufs: string; outLufs: string; dur: string; saved: string; size: number } {
  const line = (re: RegExp) => re.exec(stdout)?.[1] ?? "";
  return {
    inLufs: line(/^IN_LUFS (.+)$/m),
    outLufs: line(/^OUT_LUFS (.+)$/m),
    dur: line(/^DUR (.+)$/m),
    saved: line(/^SAVED (.+)$/m),
    size: Number(line(/^SIZE (\d+)$/m) || 0),
  };
}

const home = (p: string) => p.replace(/^\/root\//, "~/");
type Runner = (botId: string, userId: string, argv: string[], timeoutSec: number, signal?: AbortSignal) => Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>;
let runner: Runner = (botId, userId, argv, timeoutSec, signal) => linuxExec(botId, userId, workspaceOf(botId), argv, timeoutSec, { signal, maxBytes: 200_000 });
/** For tests: replace what runs the script (null puts the real one back). */
export const setVoicePrepRunner = (fn: Runner | null) => { runner = fn ?? ((botId, userId, argv, timeoutSec, signal) => linuxExec(botId, userId, workspaceOf(botId), argv, timeoutSec, { signal, maxBytes: 200_000 })); };

type Ctx = { bot: { id: string }; user: { id: string }; signal: AbortSignal };
async function runPrep(mode: "clean" | "measure", a: Record<string, any>, c: Ctx) {
  const argv = voicePrepArgs(mode, { input: a.input, output: a.output });
  if (!Array.isArray(argv)) return { error: argv.error };
  const timeoutSec = 300;
  const r = await runner(c.bot.id, c.user.id, argv, timeoutSec, c.signal);
  if (r.timedOut) return { error: `ffmpeg took longer than ${timeoutSec} s and was stopped.` };
  if (r.code !== 0) return { error: clip(r.stderr.trim() || `failed (exit ${r.code})`, 800) };
  const out = parseVoicePrepOutput(r.stdout);
  if (mode === "measure" && !out.inLufs) return { error: "ffmpeg gave no loudness measure back." };
  if (mode === "clean" && !out.saved) return { error: "ffmpeg gave no file back." };
  return out;
}

const str = (description: string) => ({ type: "string", description });
const PATH_HINT = "Path of the audio file on your computer, e.g. ~/files/voice-note.webm or ~/files/studio-take.wav";

export const voicePrepTools: BuiltinTool[] = [{
  spec: {
    name: "voice_prep",
    description: "Prepare an audio file on your computer with ffmpeg: action \"clean\" trims leading/trailing silence, removes low rumble and normalizes loudness (-16 LUFS) into a new 24 kHz WAV (by default <name>-clean.wav next to it; the original is left as it is) — the right preparation for a voice-clone reference or a video voice-over; action \"measure\" only reports duration and integrated loudness (LUFS), writing nothing. Use \"clean\" before registering a clone (OmniVoice tab) or delivering a voice-over, and \"measure\" to check a generated take's level.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["clean", "measure"], description: "\"clean\" to prepare a new file, \"measure\" to only report levels" },
        input: str(PATH_HINT),
        output: str("Optional path of the cleaned WAV; a number is added if it exists"),
      },
      required: ["action", "input"],
    },
  },
  activity: "saving", label: "Preparing audio", group: "files", sensitive: true, audited: true,
  detail: (a) => String(a.input ?? "").split("/").pop(),
  async run(a: Record<string, any>, c): Promise<ToolOutput> {
    if (a.action !== "clean" && a.action !== "measure") return { content: 'action must be "clean" or "measure".', isError: true, summary: "nothing prepared" };
    const r = await runPrep(a.action, a, c);
    if ("error" in r) return { content: r.error!, isError: true, summary: "not prepared" };
    if (a.action === "measure") {
      return { content: `${String(a.input).split("/").pop()}: duration ${r.dur || "?"} s, loudness ${r.inLufs ? `${r.inLufs} LUFS` : "unknown"}.`, summary: `${r.inLufs || "?"} LUFS` };
    }
    return {
      content: `Cleaned. Saved as ${home(r.saved)} (${r.size} bytes). Loudness: ${r.inLufs || "?"} LUFS before, ${r.outLufs || "?"} LUFS after; duration ${r.dur || "?"} s (before cleaning).`,
      summary: home(r.saved).split("/").pop(),
    };
  },
}];

/** Voice preparation tools exist only where bots have a Linux computer (ffmpeg in the desktop image). */
export const voicePrepAvailable = () => computerKind() === "linux";
