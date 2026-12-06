export interface StudioMotion {
  type: "timeline";
  start: number;
  end: number;
  title: string;
  steps: string[];
}

export function validStudioMotion(value: unknown, duration: number): value is StudioMotion | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  const motion = value as StudioMotion;
  return motion.type === "timeline" &&
    Number.isFinite(motion.start) && Number.isFinite(motion.end) && motion.start >= 0 &&
    motion.end - motion.start >= 0.499999 && motion.end - motion.start <= 30.000001 && motion.end <= duration + 0.000001 &&
    typeof motion.title === "string" && !!motion.title.trim() && motion.title.length <= 64 &&
    Array.isArray(motion.steps) && motion.steps.length >= 2 && motion.steps.length <= 4 &&
    motion.steps.every(step => typeof step === "string" && !!step.trim() && step.length <= 48);
}

export const studioMotionSchema = {
  type: "object",
  description: "An optional editable animated HyperFrames timeline over the video. Only add it when requested. Seconds are relative to the edited clip, not to the full rush.",
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["timeline"] },
    start: { type: "number", minimum: 0 },
    end: { type: "number", description: "End in seconds, up to 30 seconds after start and within the video." },
    title: { type: "string", maxLength: 64 },
    steps: { type: "array", minItems: 2, maxItems: 4, items: { type: "string", maxLength: 48 } },
  },
  required: ["type", "start", "end", "title", "steps"],
} as const;

const escapeMarkup = (text: string) => text.replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] ?? char));

export function timelineMarkup(motion: StudioMotion): string {
  return '<div class="hf-track"><span class="hf-title">' + escapeMarkup(motion.title) +
    '</span><ol>' + motion.steps.map((step, index) =>
      '<li style="--step:' + index + '"><span class="hf-dot"></span><span>' + escapeMarkup(step) + '</span></li>',
    ).join("") + '</ol></div>';
}

export const timelineStyle = [
  '.hf-stage{container-type:inline-size;position:absolute;inset:0;pointer-events:none}',
  '.hf-stage *{box-sizing:border-box}',
  '.hf-track{position:absolute;top:7%;left:5%;right:5%;padding:2.1cqw 2.8cqw 2.6cqw;',
  'overflow:hidden;background:rgba(12,21,34,.97);color:#fff;border-radius:1.55cqw;border:1px solid #53677d;',
  'font:700 2.8cqw/1.22 "Liberation Sans",Arial,sans-serif;animation:hf-enter .28s ease-out both}',
  '.hf-title{display:block;color:#ffca91;overflow-wrap:anywhere}',
  '.hf-track ol{list-style:none;padding:0;margin:1.55cqw 0 0;display:grid;grid-auto-columns:1fr;grid-auto-flow:column}',
  '.hf-track li{min-width:0;position:relative;padding:1.3cqw 1cqw 0 0;border-top:.22cqw solid #d89963;',
  'overflow-wrap:anywhere;font-size:2cqw;animation:hf-enter .24s ease-out both;animation-delay:calc(.10s + var(--step)*.12s)}',
  '.hf-dot{position:absolute;left:0;top:-.48cqw;width:.75cqw;height:.75cqw;border-radius:50%;background:#ffbc7b}',
  '.hf-seek .hf-track,.hf-seek li{animation-play-state:paused}',
  '.hf-seek .hf-track{animation-delay:var(--offset)}',
  '.hf-seek li{animation-delay:calc(var(--offset) + .10s + var(--step)*.12s)}',
  '@keyframes hf-enter{from{opacity:0;transform:translateY(.9cqw)}to{opacity:1;transform:translateY(0)}}',
].join("");

/** A standalone HyperFrames alpha composition. Only the overlay's own duration is rendered. */
export function timelineComposition(motion: StudioMotion, aspect: string): string {
  const width = aspect === "vertical" ? 720 : 1280;
  const height = aspect === "wide" ? 720 : 1280;
  const length = Math.round((motion.end - motion.start) * 1000000) / 1000000;
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Frise Sklubot</title>' +
    '<style>html,body{margin:0;background:transparent}#sklubot-timeline{position:relative;width:' + width +
    'px;height:' + height + 'px;background:transparent}' + timelineStyle + '</style></head><body>' +
    '<main id="sklubot-timeline" class="hf-stage" data-composition-id="sklubot-timeline" data-no-timeline data-start="0" data-duration="' + length +
    '" data-width="' + width + '" data-height="' + height + '" data-fps="25">' +
    timelineMarkup(motion) + '</main></body></html>';
}
