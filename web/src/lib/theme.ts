/**
 * The document's theme (data-theme on <html>, tokens.css): the person's choice, or the system's; a page with one look of
 * its own (the public landing, always dark) holds it while it is shown (forceDarkTheme). Kept out of store.ts.
 */
import type { Theme } from "../store";

/** A page that has one look of its own (the public landing is always dark) holds it while it is shown. */
let forcedDark = false;
let lastTheme: Theme = "system";
export function forceDarkTheme(on: boolean): void { forcedDark = on; applyTheme(lastTheme); }

export function applyTheme(theme: Theme): void {
  lastTheme = theme;
  const dark = forcedDark || theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  // Keeps the phone status bar / installed-app title bar in step with the theme.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#121115" : "#f7f4f0");
}
