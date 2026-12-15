import { computerKind, workspaceOf } from "./computer.js";
import { linuxExec } from "./linux.js";
import { clip } from "./store.js";
import type { BuiltinTool, ToolOutput } from "./agent/tools.js";

/**
 * Video breakdown (« reverse-engineer any video, shot by shot » — idea from JuneYaooo/rea-video, Apache-2.0,
 * reimplemented here): detect the shots of a rush with ffmpeg (scene-change metadata), extract one frame per
 * shot, and write a VIDEO.md breakdown skeleton (timecodes, durations, frame per shot) the bot then fills in
 * after looking at the frames (the first ones ride along with this tool's answer): per shot, how it was made
 * (filmed / AI-generated / screen code / graphics…) and how to remake it. Same posture as office.ts/voiceprep:
 * one closed sh script on the bot's own computer, every value an argument, the source never touched.
 */

export const VIDEO_EXT = /\.(mp4|mov|webm|mkv)$/i;
export const MAX_BREAKDOWN_SHOTS = 60;

export const VIDEO_BREAKDOWN_SCRIPT = `set -u
in="$1"; outdir="$2"
command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg is not installed on this computer: the server's desktop image provides it (rebuild the desktop image)." >&2; exit 20; }
case "$in" in "~/"*) in="/root/\${in#"~/"}";; /*) ;; *) in="/root/$in";; esac
[ -f "$in" ] || { echo "There is no file at $in." >&2; exit 21; }
case "$outdir" in "") dir=$(dirname -- "$in"); base=$(basename -- "$in"); outdir="$dir/\${base%.*}-breakdown";; "~/"*) outdir="/root/\${outdir#"~/"}";; /*) ;; *) outdir="/root/$outdir";; esac
mkdir -p "$outdir/frames"
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 -- "$in" 2>/dev/null || echo "")
[ -n "$dur" ] || { echo "ffprobe could not read the duration of $in." >&2; exit 22; }
echo "DUR $dur"
ffmpeg -hide_banner -loglevel info -i "$in" -vf "select='gt(scene,0.35)',metadata=print:file=-" -f null - > /tmp/vb-meta.txt 2>/dev/null || true
{ echo "0"; grep -oE "pts_time[:=][0-9.]+" /tmp/vb-meta.txt | grep -oE "[0-9.]+$"; echo "$dur"; } | awk 'NR==1 || $1 > prev + 0.05 { print; prev = $1 }' > /tmp/vb-cuts.txt
total=$(wc -l < /tmp/vb-cuts.txt); shots=$((total - 1)); [ "$shots" -gt 60 ] && shots=60
video="$outdir/VIDEO.md"
{
  echo "# Video breakdown"
  echo
  echo "Source: $(basename -- "$in") — duration $dur s, $shots shot(s) detected (ffmpeg scene change). Fill Type and Remake per shot after viewing the frames."
  echo
  echo "| # | Start | End | Duration (s) | Frame | Type (filmed / AI / screen / graphics) | Remake notes |"
  echo "| --- | --- | --- | --- | --- | --- | --- |"
} > "$video"
n=0; prev=""
while IFS= read -r t; do
  if [ -n "$prev" ]; then
    n=$((n+1)); [ "$n" -gt 60 ] && break
    mid=$(awk -v a="$prev" -v b="$t" 'BEGIN{d=(a+b)/2; printf "%.3f", d}')
    dur_s=$(awk -v a="$prev" -v b="$t" 'BEGIN{printf "%.3f", b-a}')
    num=$(printf "%03d" "$n")
    ffmpeg -y -hide_banner -loglevel error -ss "$mid" -i "$in" -frames:v 1 -vf "scale=640:-1" -q:v 3 "$outdir/frames/shot-$num.jpg" 2>/dev/null || continue
    printf "| %s | %s | %s | %s | frames/shot-%s.jpg |  |  |\n" "$num" "$prev" "$t" "$dur_s" "$num" >> "$video"
    echo "SHOT $n $prev $t $outdir/frames/shot-$num.jpg"
  fi
  prev="$t"
done < /tmp/vb-cuts.txt
echo "SHOTS $n"
echo "DIR $outdir"
echo "VIDEO $video"
`;

/** The argument list for one breakdown (exported for tests): `sh -c SCRIPT sh input outdir`. */
export function videoBreakdownArgs(a: { input: string; outputDir?: string }): string[] | { error: string } {
  const input = String(a.input ?? "").trim();
  if (!input) return { error: "Give the path of the video file." };
  if (/[\0\n]/.test(input) || /[\0\n]/.test(String(a.outputDir ?? ""))) return { error: "A path must be one line." };
  if (!VIDEO_EXT.test(input)) return { error: "Only MP4, MOV, WebM or MKV videos can be broken down." };
  return ["sh", "-c", VIDEO_BREAKDOWN_SCRIPT, "sh", input, String(a.outputDir ?? "").trim()];
}

export interface BreakdownShot { index: number; start: number; end: number; frame: string }
/** What the script printed: duration, shots with their frame files, the breakdown folder and VIDEO.md. */
export function parseBreakdownOutput(stdout: string): { dur: string; shots: BreakdownShot[]; dir: string; video: string } {
  const shots: BreakdownShot[] = [];
  for (const m of stdout.matchAll(/^SHOT (\d+) ([\d.]+) ([\d.]+) (.+)$/gm)) {
    shots.push({ index: Number(m[1]), start: Number(m[2]), end: Number(m[3]), frame: m[4].trim() });
  }
  const line = (re: RegExp) => re.exec(stdout)?.[1] ?? "";
  return { dur: line(/^DUR (.+)$/m), shots, dir: line(/^DIR (.+)$/m), video: line(/^VIDEO (.+)$/m) };
}

const home = (p: string) => p.replace(/^\/root\//, "~/");
type Runner = (botId: string, userId: string, argv: string[], timeoutSec: number, signal?: AbortSignal) => Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>;
let runner: Runner = (botId, userId, argv, timeoutSec, signal) => linuxExec(botId, userId, workspaceOf(botId), argv, timeoutSec, { signal, maxBytes: 200_000 });
/** For tests: replace what runs the script (null puts the real one back). */
export const setVideoBreakdownRunner = (fn: Runner | null) => { runner = fn ?? ((botId, userId, argv, timeoutSec, signal) => linuxExec(botId, userId, workspaceOf(botId), argv, timeoutSec, { signal, maxBytes: 200_000 })); };
/** Reads one extracted frame (JPEG) from the bot's computer for the bot to look at. */
const readFrame = async (botId: string, userId: string, path: string, signal?: AbortSignal) => {
  try {
    const r = await linuxExec(botId, userId, workspaceOf(botId), ["cat", "--", path], 30, { signal, maxBytes: 2_000_000 });
    return r.code === 0 && r.raw.length > 500 ? r.raw : null;
  } catch { return null; }
};

const FRAME_NOTES = "For each shot, look at its frame (frames/shot-NNN.jpg here, or the pictures attached to this result for the first ones) and fill its Type and Remake notes in VIDEO.md: filmed on camera, AI-generated, screen recording/code, or graphics/animation — with what you see (subject, camera, light, text) and how to remake it. Edit VIDEO.md with your file tools, then show the owner the finished breakdown.";

export const videoBreakdownTool: BuiltinTool = {
  spec: {
    name: "video_breakdown",
    description: `Reverse-engineer a video shot by shot: detects the shots with ffmpeg, extracts one frame per shot (at most ${MAX_BREAKDOWN_SHOTS}) and writes a VIDEO.md breakdown skeleton (timecodes, durations, frame paths) next to the video. ${FRAME_NOTES} Use it when the user uploads a video (a rush, an ad, a clip they like) and asks how it was made or how to remake it.`,
    inputSchema: {
      type: "object",
      properties: {
        input: { type: "string", description: "Path of the video on your computer, e.g. ~/files/pub-ad.mp4" },
        output_dir: { type: "string", description: "Optional folder for the frames and VIDEO.md (default: <video>-breakdown next to it)" },
      },
      required: ["input"],
    },
  },
  activity: "reading", label: "Breaking down the video", group: "files", audited: true,
  detail: (a) => String(a.input ?? "").split("/").pop(),
  async run(a: Record<string, any>, c): Promise<ToolOutput> {
    const argv = videoBreakdownArgs({ input: a.input, outputDir: a.output_dir });
    if (!Array.isArray(argv)) return { content: argv.error, isError: true, summary: "not broken down" };
    const timeoutSec = 900;
    const r = await runner(c.bot.id, c.user.id, argv, timeoutSec, c.signal);
    if (r.timedOut) return { content: `ffmpeg took longer than ${timeoutSec} s and was stopped.`, isError: true, summary: "not broken down" };
    if (r.code !== 0) return { content: clip(r.stderr.trim() || `ffmpeg failed (exit ${r.code})`, 800), isError: true, summary: "not broken down" };
    const out = parseBreakdownOutput(r.stdout);
    if (!out.shots.length) return { content: "ffmpeg found no shot to extract (no scene change detected).", isError: true, summary: "0 shot" };
    const text = `Broken down: ${out.shots.length} shot(s), ${out.dur || "?"} s. Frames in ${home(out.dir)}, skeleton written to ${home(out.video)}. First shots: ${out.shots.slice(0, 8).map((s) => `#${s.index} ${s.start.toFixed(1)}s`).join(", ")}${out.shots.length > 8 ? "…" : ""}. ${FRAME_NOTES}`;
    const images: { type: "image"; mediaType: string; data: string }[] = [];
    for (const shot of out.shots.slice(0, 8)) {
      const jpg = await readFrame(c.bot.id, c.user.id, shot.frame, c.signal);
      if (jpg) images.push({ type: "image", mediaType: "image/jpeg", data: jpg.toString("base64") });
    }
    return {
      content: images.length ? [{ type: "text", text }, ...images] : text,
      summary: `${out.shots.length} shots → VIDEO.md`,
    };
  },
};

/** The breakdown tool exists only where bots have a Linux computer (ffmpeg in the desktop image). */
export const videoBreakdownAvailable = () => computerKind() === "linux";
