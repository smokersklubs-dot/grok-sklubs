/**
 * « Prendre la main » from a phone: the bot's Linux screen takes the phone's own size (server: screenfit.ts,
 * docker/desktop/screen-size.sh), so it fills the phone held upright at one remote pixel per CSS pixel — pages show their
 * mobile layout, nothing is tiny, the finger lands where it points. The size sent is the screen box's, in whole CSS
 * pixels, rounded down to even numbers (as the server does), within the server's limits.
 */
export const FIT_MIN = 320;
export const FIT_MAX_W = 1280;
export const FIT_MAX_H = 1600;

/** A phone: a coarse pointer (a finger, https://developer.mozilla.org/en-US/docs/Web/CSS/@media/pointer) and a short side under 600 px. Tablets keep the computer size. */
export function isPhoneScreen(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 600;
}

/** The size to ask for a screen box of w × h CSS pixels, or null when the box is out of range (being laid out, folded away). */
export function phoneFitSize(w: number, h: number): { width: number; height: number } | null {
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  const width = Math.floor(w / 2) * 2, height = Math.floor(h / 2) * 2;
  if (width < FIT_MIN || height < FIT_MIN || width > FIT_MAX_W || height > FIT_MAX_H) return null;
  return { width, height };
}

/** Small changes (a browser bar sliding by a few pixels) are not worth resizing a whole desktop for. */
export function fitChanged(prev: { width: number; height: number } | null, next: { width: number; height: number }): boolean {
  return !prev || Math.abs(prev.width - next.width) > 8 || Math.abs(prev.height - next.height) > 24;
}
