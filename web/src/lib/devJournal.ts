import type { JournalEntry } from "../types";

/** Developer Studio « Journal des commandes » (DV03): tools of the action journal that are commands on a computer. */
export const COMMAND_TOOLS: ReadonlySet<string> = new Set(["shell", "ssh_exec"]);
/** How many of the agent's latest journal lines the panel reads. */
export const JOURNAL_WINDOW = 200;

/** The commands of a journal page, oldest first (the order they ran); every outcome kept, failures included. */
export function commandLines(entries: readonly JournalEntry[]): JournalEntry[] {
  return entries.filter((e) => COMMAND_TOOLS.has(e.tool)).sort((a, b) => a.at - b.at || a.id - b.id);
}
