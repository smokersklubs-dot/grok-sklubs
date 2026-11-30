import { q } from "./db.js";

/**
 * Daily image cap (our own code): at most IMAGE_DAILY_MAX paid pictures (made or edited) per account and per day (UTC),
 * IMAGE_DAILY_DEFAULT when not set, 0 = no daily limit. Free pictures on the owner's own GPU (Wan2GP) are not counted.
 * The cap comes on top of the price card and the spending caps; reaching it refuses the call before anything is sent.
 */
q.run("CREATE TABLE IF NOT EXISTS image_daily (user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (user_id, day))");
export const IMAGE_DAILY_DEFAULT = 40;
const day = () => new Date().toISOString().slice(0, 10);

export function imageDailyMax(): number {
  const raw = process.env.IMAGE_DAILY_MAX;
  const n = raw === undefined || raw.trim() === "" ? IMAGE_DAILY_DEFAULT : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : IMAGE_DAILY_DEFAULT;
}
export function imageCapLeft(userId: string): number {
  const max = imageDailyMax();
  if (max === 0) return Infinity;
  const used = q.get<{ n: number }>("SELECT n FROM image_daily WHERE user_id = ? AND day = ?", userId, day())?.n ?? 0;
  return Math.max(0, max - used);
}
export function countImage(userId: string) {
  q.run("INSERT INTO image_daily (user_id, day, n) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET n = n + 1", userId, day());
  q.run("DELETE FROM image_daily WHERE day < ?", new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
}
/** The refusal the bot reads when the cap is reached, or null. */
export const imageCapRefusal = (userId: string): string | null =>
  imageCapLeft(userId) > 0 ? null : `The account reached its daily limit of ${imageDailyMax()} pictures (made or edited). Nothing was made or charged. It starts again tomorrow; the server's admin sets it with IMAGE_DAILY_MAX.`;
