# CS02 — Advanced Video Editing Engine: tranche 1

Base CS01: b6edbcd607e86e6b4c7125e32507e312e4873405. Prior Studio already supports transcription, rough cuts, editable multitrack timelines, local audio rhythm and private MP4 rendering. This tranche extends the existing Studio; no additional renderer or provider.

## Native tools registered on Linux bot desktops
- `video_studio_media_inspect`: probes a private imported file with local FFprobe, returning actual container duration, byte size, first video/audio stream and selected stream metadata. Optional silence mode decodes at most 60 seconds to mono PCM and measures quiet intervals by 20 ms RMS windows. Reports source timestamps, threshold and analyzed length. It does not infer words or decide which silences should be removed.
- `video_studio_assemble_rush`: creates a NEW private editable project from explicitly chosen passages of a single uploaded MP4/MOV/WebM. Actual FFprobe duration bounds source ranges; each passage has matching video/audio source and timeline positions where audio exists. Preserves source, playback order as requested (including reordering), optional gain 0–1, source orientation by default, and the existing Studio format. No automatic subtitle or cut selection. Preview before using existing `video_studio_render` to produce the final MP4.

Example, after inspection and owner-selected passages:
`video_studio_assemble_rush({file:"uploads/rush.mp4",title:"Démo",ranges:[{start:0,end:3},{start:5,end:9}],volume:0.8})`.
The actual file must exist in the bot's library. A seven-second plan is not a verified seven-second MP4; render and inspect the output.

## Resource and security limits
Existing owner context and private library access, no URL or arbitrary input/output paths. Python uses directory/file descriptors, O_NOFOLLOW, regular file check, 1 GiB input maximum, fixed executable arguments, demux and protocol allowlists, timeouts, limited PCM and JSON results. Two simultaneous inspection jobs per server process, one per account. Montage limits: 24 passages, 0.5–60 seconds each, five minutes overall, up to 48 paired clips. Original media remains unchanged. This is not a hardened decoder sandbox by itself: the isolated bot Linux desktop and its resource protections remain necessary. Probe metadata is not proof of full-file decodability, constant frame rate, exact A/V sync or perceptual quality.

## Evidence (2026-12-09)
Linux FFmpeg 7.1.5 and Node.js 22.16.0: seven real Python tests on synthetic MP4 fixtures passed, including silence at 1–2s, source-time offsets, symlink/path rejection, no audio, input bounds and unchanged bytes. Five pure cut-plan tests passed (paired offsets, ordering, limits, validation and immutability). Four Git blob hashes checked against the tested local sources; TS test import adjusted only to the repository path. Dedicated Linux Python CI workflow added. The new native agent-tool integration, full server typecheck and actual editable montage/MP4 end-to-end rendering require qualification; no claim of completion for these. No external API, dependency added to application manifests, merge or deployment.

## Next
CS02.2: connect measured suggestions to a reviewable cut list with retained speech context; add native end-to-end tool tests and render the synthetic montage through existing Studio MP4 pipeline. Then improve audio fades at cuts, multi-source assembly, mix/loudness verification and output review. Keep CS01 and WD02 qualifications separate and preserve no-spend policy.
