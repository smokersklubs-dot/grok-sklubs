/** « Communauté » (components/CatalogueCommunity.tsx, server/src/community.ts): pure helpers, tested in web/scripts/community.test.mjs. */
import { matchesQuery } from "./catalogue.ts";

export type CommunityKindFilter = "all" | "skill" | "app";
interface Listed { kind: "skill" | "app"; title: string; summary: string; author: string }

/** The items of a kind ("all": both) whose title, summary or author match every word of the query. */
export function communityShown<T extends Listed>(items: T[], kind: CommunityKindFilter, query: string): T[] {
  return items.filter((x) => (kind === "all" || x.kind === kind) && matchesQuery(query, [x.title, x.summary, x.author]));
}

export interface ShareForm { kind: "" | "skill" | "app"; source: string; title: string; consent: boolean }
/** Publishing needs a source, a title and the explicit consent box: nothing is ever shared without them. */
export const canShare = (f: ShareForm): boolean => (f.kind === "skill" || f.kind === "app") && !!f.source && !!f.title.trim() && f.consent === true;
