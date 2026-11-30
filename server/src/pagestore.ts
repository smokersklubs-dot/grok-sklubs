import { readLibraryFile } from "./computer.js";
import { pageLimits, pageVersions } from "./pagefiles.js";

/**
 * S1 — what a page shows comes from the database, never from the bot's library.
 *
 * A page's HTML is also saved in the bot's library (`artifacts/<name>.html`, `pages/<name>.html`) so the bot can read
 * and work on it; but on a Linux computer that library is mounted read-write at /root/files (linux.ts libraryMount),
 * so any program there could rewrite it without a version and without anyone seeing. The page served (/p/…), its
 * export, its source given back to the bot and the base of an edit are therefore the latest version kept in
 * page_versions (written only by page_publish / artifact_create / page_edit / artifact_update, a restore, or the owner's
 * "make it a version" below). The files next to the HTML already live in the database only (page_files).
 *
 * A change made on disk becomes a page only as a NEW version, made by the bot through its tools (page_publish with the
 * new HTML) or by the owner (makeVersionFromLibrary), and the version says who made it.
 */
type PageRef = { botId: string; path: string; userId: string };

function libraryCopy(page: Pick<PageRef, "botId" | "path">): string | null {
  // Through the library guard: a page file the bot replaced with a link is refused, never read.
  try { return readLibraryFile(page.botId, page.path).toString("utf8"); } catch { return null; }
}
/**
 * The HTML to serve. A page published before versions existed has none yet: its library copy is taken once, as a
 * version made by Sklubot ("upgrade"), and from then on the database is the reference.
 */
export function currentHtml(page: PageRef): string | null {
  const stored = pageVersions.latestHtml(page.botId, page.path);
  if (stored !== null) return stored;
  const disk = libraryCopy(page);
  if (disk === null) return null;
  pageVersions.record(page.userId, page.botId, page.path, disk, "kept at upgrade", "upgrade");
  return disk;
}
/** The library copy differs from the page (changed outside the workshop, or removed). */
export function libraryChanged(page: PageRef): "changed" | "missing" | null {
  const stored = pageVersions.latestHtml(page.botId, page.path);
  if (stored === null) return null;
  const disk = libraryCopy(page);
  return disk === null ? "missing" : disk === stored ? null : "changed";
}
/** The owner's gesture: the library copy becomes a new version (theirs). False when there is nothing to take. */
export function makeVersionFromLibrary(page: PageRef): boolean {
  const disk = libraryCopy(page);
  if (disk === null || disk === pageVersions.latestHtml(page.botId, page.path) || Buffer.byteLength(disk) > pageLimits(page.userId).htmlBytes) return false;
  pageVersions.record(page.userId, page.botId, page.path, disk, "copied from the library", "owner");
  return true;
}
