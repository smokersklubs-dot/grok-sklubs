/**
 * A whole-disk search refused before it runs (routine investigation, R2). A bot told to use a tool it only saw by name
 * (my_computers…) sometimes went looking for it as a file: `find / -name "*my_computers*"`, `grep -r … /`, `du /`. That
 * walks every disk of the computer, runs for minutes, times out and proves nothing: a tool is not a file.
 *
 * Kept narrow on purpose: only find, grep/egrep/fgrep with -r, rg and du, only when one of their paths is exactly "/",
 * and never when the command limits itself (find -maxdepth / -xdev / -mount, rg --max-depth / --one-file-system,
 * du -x / --max-depth). Any other command runs as before.
 */

/** Words of one simple command (quotes dropped); good enough to read paths and options, not a shell parser. */
const wordsOf = (segment: string): string[] => (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ""));

/** Wrappers that run the next word as the command. */
const WRAPPERS = new Set(["sudo", "nice", "ionice", "time", "command", "exec", "nohup"]);

function scansWholeDisk(words: string[]): boolean {
  let i = 0;
  while (i < words.length && (WRAPPERS.has(words[i]) || /^\w+=/.test(words[i]) || (words[i] === "timeout" && ++i))) i++;
  const cmd = (words[i] ?? "").split("/").pop() ?? "";
  const args = words.slice(i + 1);
  const root = args.includes("/");
  if (!root) return false;
  const has = (...opts: string[]) => args.some((a) => opts.some((o) => a === o || a.startsWith(`${o}=`)));
  switch (cmd) {
    case "find": {
      // find's paths come before its first expression word.
      const first = args.findIndex((a) => a.startsWith("-") || a === "(" || a === "!");
      const paths = first < 0 ? args : args.slice(0, first);
      return paths.includes("/") && !has("-maxdepth", "-xdev", "-mount");
    }
    case "grep": case "egrep": case "fgrep":
      return args.some((a) => a === "--recursive" || a === "--dereference-recursive" || /^-[A-Za-z]*[rR]/.test(a));
    case "rg":
      return !has("--max-depth", "-d", "--maxdepth", "--one-file-system");
    case "du":
      return !has("-x", "--one-file-system", "--max-depth", "-d") && !args.some((a) => /^-[A-Za-z]*x/.test(a));
    default:
      return false;
  }
}

export const WHOLE_DISK_REFUSAL = "Refused: this command searches the whole disk from / — it is slow, usually times out and finds nothing useful. "
  + "Tools are not files on the computer: a tool listed only by name is loaded with tool_search (give its exact name), then called. "
  + "To find a file, search your own folders, e.g. find ~/files -name '…'; if you really need /, add -maxdepth (find) or -xdev.";

/** The refusal for a command that would search the whole disk from "/", or null. */
export function wholeDiskScanRefusal(command: string): string | null {
  for (const segment of command.split(/&&|\|\||[;|\n&]/)) if (scansWholeDisk(wordsOf(segment.trim()))) return WHOLE_DISK_REFUSAL;
  return null;
}
