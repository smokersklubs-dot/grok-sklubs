import { config } from "../config.js";
import { pageVersions } from "../pagefiles.js";
import { pages, type PageRecord } from "../store.js";

/** Recheck the page immediately before a synchronous save. The photo credit
 * lookup may have yielded to another writer, an unshare or a token rotation.
 * Bind legacy callers to the revision at entry even if they omitted version. */
export function pageUnchanged(page: PageRecord, version: number | undefined): boolean {
  const live = pages.forPath(page.botId, page.path, config.publicUrl);
  return !!live && live.userId === page.userId && live.token === page.token &&
    live.visibility === page.visibility && pageVersions.list(page.botId, page.path)[0]?.id === version;
}

export const changedPage = () => ({
  isError: true as const,
  content: "The page changed. Read it again with page_source before editing. Nothing was changed.",
});
