/**
 * What the studio does not do (no engine behind it), so that no screen shows a button that goes nowhere: the editor
 * lists these as « Indisponible » with the reason, and the bots read the same list in video_studio_catalog.
 * Adding an engine removes its line here. This module must not import anything at run time.
 */
export const studioUnavailable = [
  { id: "ratio-4-5", reason: "The 4:5 picture format is not supported: the film is vertical (9:16), square (1:1) or wide (16:9)." },
  { id: "mix-advanced", reason: "Solo, left/right balance, equaliser and compressor are not supported: the mix has volume, volume points, fades, ducking and loudness normalisation." },
  { id: "speed-curve", reason: "Speed curves, speed ramps, reverse and freeze frame are not supported: a clip has one constant speed from ×0.25 to ×4." },
  { id: "export-free", reason: "Free codec, frame rate and bitrate are not supported: exports use the platform presets (H.264/AAC, 30 fps, platform size and bitrate, -14 LUFS)." },
] as const;
export type StudioUnavailableId = (typeof studioUnavailable)[number]["id"];
