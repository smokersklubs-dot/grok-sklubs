export const poses = [
  "rest",
  "closed_m",
  "tight_u",
  "small_o",
  "mid_smile",
  "open_smile",
  "wide_ah",
] as const;
type Pose = (typeof poses)[number];
export type Track = {
  version: 1;
  audioId: string;
  duration: number;
  source: "energy" | "aligned";
  cues: [number, Pose][];
};
export function valid(t: Track) {
  return (
    !!t &&
    t.version === 1 &&
    typeof t.audioId === "string" &&
    !!t.audioId &&
    ["energy", "aligned"].includes(t.source) &&
    Number.isFinite(t.duration) &&
    t.duration > 0 &&
    Array.isArray(t.cues) &&
    t.cues.every(
      (c, i) =>
        Array.isArray(c) &&
        c.length === 2 &&
        Number.isFinite(c[0]) &&
        c[0] >= 0 &&
        c[0] < t.duration &&
        (!i || c[0] > t.cues[i - 1][0]) &&
        poses.includes(c[1]),
    )
  );
}
export function analyse(
  audioId: string,
  data: Float32Array,
  rate: number,
): Track {
  if (!Number.isFinite(rate) || rate <= 0) throw RangeError();
  const cues: Track["cues"] = [],
    step = Math.max(1, Math.round(rate * 0.05));
  for (let i = 0; i < data.length; i += step) {
    let e = 0;
    const end = Math.min(data.length, i + step);
    for (let j = i; j < end; j++) e += data[j] ** 2;
    const rms = Math.sqrt(e / (end - i)),
      p =
        poses[
          rms < 0.009
            ? 0
            : rms < 0.025
              ? 1
              : rms < 0.05
                ? 3
                : rms < 0.09
                  ? 4
                  : rms < 0.16
                    ? 5
                    : 6
        ];
    if (!cues.length || cues[cues.length - 1][1] !== p)
      cues.push([i / rate, p]);
  }
  return {
    version: 1,
    audioId,
    duration: data.length / rate,
    source: "energy",
    cues,
  };
}
export function sample(t: Track, time: number, playing: boolean): Pose {
  if (!playing || !(time >= 0 && time < t.duration)) return "rest";
  let l = 0,
    h = t.cues.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (t.cues[m][0] <= time) l = m + 1;
    else h = m;
  }
  return l ? t.cues[l - 1][1] : "rest";
}
