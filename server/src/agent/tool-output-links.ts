export function hostOf(url: unknown): string | undefined {
  try { return new URL(/^[a-z]+:/i.test(String(url)) ? String(url) : `https://${url}`).hostname.replace(/^www\./, ""); } catch { return undefined; }
}

/** A command that reads a tool result kept whole on the computer (it may be a web page or an app's answer). */
export const readsKeptOutput = (command: string) => /\.sklubot\/outputs/.test(command);
