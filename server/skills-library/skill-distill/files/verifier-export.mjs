/** Run with Node and FFmpeg on the bot's computer. Only reads the selected export. */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    size: { type: "string" }, fps: { type: "string" }, seconds: { type: "string" }, audio: { type: "boolean" },
  },
});
if (positionals.length !== 1) throw Error("Usage: node verifier-export.mjs FILE [--size 1080x1920] [--fps 25] [--seconds 8] [--audio]");
const file = resolve(positionals[0]);
function run(program, args) {
  const proc = spawnSync(program, args, { encoding: "utf8", timeout: 180000, windowsHide: true });
  if (proc.error || proc.status !== 0) throw Error(proc.error?.message || proc.stderr?.trim() || program + " failed");
  return proc.stdout;
}
const probe = JSON.parse(run("ffprobe", ["-v","error","-show_streams","-show_format","-of","json",file]));
const video = probe.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic);
const audio = probe.streams.find(s => s.codec_type === "audio");
if (!video) throw Error("Missing video stream");
const [num, den] = video.avg_frame_rate.split("/").map(Number);
const fps = num / den;
const seconds = Number(probe.format.duration);
if (!(Number.isFinite(fps) && fps > 0 && Number.isFinite(seconds) && seconds > 0)) throw Error("Unreadable frame rate or duration");
if (values.audio && !audio) throw Error("Missing expected audio");
if (values.size && values.size !== video.width + "x" + video.height) throw Error("Unexpected dimensions");
if (values.fps && !(Math.abs(Number(values.fps) - fps) < 0.02)) throw Error("Unexpected frame rate");
if (values.seconds && !(Math.abs(Number(values.seconds) - seconds) <= Math.max(0.05, 1 / fps))) throw Error("Unexpected duration");
// Decode the selected streams all the way through. Metadata alone does not establish readability.
const maps = ["-map","0:" + video.index];
if (audio) maps.push("-map","0:" + audio.index);
run("ffmpeg", ["-nostdin","-v","error","-xerror","-i",file,...maps,"-f","null","-"]);
console.log(JSON.stringify({ width: video.width, height: video.height, fps, seconds, video: video.codec_name,
  audio: audio?.codec_name ?? null, audioChannels: audio?.channels ?? 0, decoded: true }));
