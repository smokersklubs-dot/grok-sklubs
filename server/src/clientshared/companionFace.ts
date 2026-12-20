/** Shared presentation only. Never infer task success or voice activity from a typed message. */
export function typingIsRecent(lastEdit: number | null, now: number): boolean {
  return lastEdit !== null && Number.isFinite(lastEdit) && now >= lastEdit && now - lastEdit < 1200;
}

export function companionFacePlan(state: string, typing: boolean) {
  return {
    eyes: state === "idle" && typing ? "attentive" : "rest",
    mouth: state === "speaking" ? "talk" : "closed",
  } as const;
}

/** Schmitt trigger + silence hold to prevent the mouth from flashing between syllables. */
export function mouthWhilePlaying(open: boolean, level: number, silentMs: number): boolean {
  if (!Number.isFinite(level)) return false;
  return open ? level >= 0.024 || silentMs < 180 : level >= 0.055;
}

export function loopHealth(retryMs = 5 * 60_000) {
  const failures = new Map<string, number>();
  const key = (id: string, mood: string, px: number) => id + ":" + mood + ":" + px;
  return {
    mayLoad(id: string, mood: string, px: number, now: number) {
      const k = key(id, mood, px), until = failures.get(k);
      if (until === undefined) return true;
      if (now < until) return false;
      failures.delete(k);
      return true;
    },
    failed(id: string, mood: string, px: number, now: number) {
      failures.set(key(id, mood, px), now + retryMs);
    },
  };
}
