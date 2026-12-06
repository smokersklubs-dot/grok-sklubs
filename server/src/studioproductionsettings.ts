export const studioCaptionStyles = ["classic", "editorial", "contrast", "amber"] as const;
export type StudioCaptionStyle = (typeof studioCaptionStyles)[number];

export interface StudioMix {
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
}

export const defaultStudioMix: StudioMix = { gainDb: 0, fadeIn: 0, fadeOut: 0 };

const settings = {
  gainDb: { minimum: -24, maximum: 6 },
  fadeIn: { minimum: 0, maximum: 15 },
  fadeOut: { minimum: 0, maximum: 15 },
};
const keys = Object.keys(settings) as (keyof StudioMix)[];
export const studioMixSchema = {
  type: "object",
  description: "Master audio trim in decibels and fades in seconds. Supply all three fields.",
  properties: Object.fromEntries(keys.map(key => [key, { type: "number", ...settings[key] }])),
  required: keys,
};

export function validStudioMix(mix: unknown): mix is StudioMix | undefined {
  if (mix === undefined) return true;
  if (!mix || typeof mix !== "object") return false;
  const values = mix as Partial<Record<keyof StudioMix, unknown>>;
  return keys.every(key => {
    const value = values[key];
    return typeof value === "number" && Number.isFinite(value)
      && value >= settings[key].minimum && value <= settings[key].maximum;
  });
}

export function validCaptionStyle(value: unknown): value is StudioCaptionStyle | undefined {
  return value === undefined || studioCaptionStyles.includes(value as StudioCaptionStyle);
}

export function masterLevel(mix: StudioMix | undefined, duration: number, time: number) {
  if (!mix) return 1;
  const sum = mix.fadeIn + mix.fadeOut;
  const scale = sum > duration ? duration / sum : 1;
  const fadeIn = mix.fadeIn * scale;
  const fadeOut = mix.fadeOut * scale;
  const shape = Math.max(0, Math.min(1, fadeIn ? time / fadeIn : 1, fadeOut ? (duration - time) / fadeOut : 1));
  return Math.pow(10, mix.gainDb / 20) * shape;
}
