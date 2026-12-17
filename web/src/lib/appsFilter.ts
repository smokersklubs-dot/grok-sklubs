import type { AppCatalogEntry } from "../../../server/src/apptypes";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** The group an entry belongs to in the catalogue (same keys as catalogGroups). */
export const categoryOf = (c: AppCatalogEntry): string => (c.kind === "channel" || c.kind === "telephony" ? "channels" : c.kind === "native" ? "native" : c.category || "other");

/** The entries matching a search (name, description, category, id; accents and case ignored) and an optional group. */
export function filterCatalog(list: AppCatalogEntry[], query: string, category: string): AppCatalogEntry[] {
  const words = fold(query.trim()).split(/\s+/u).filter(Boolean);
  return list.filter((c) => {
    if (category && categoryOf(c) !== category) return false;
    if (!words.length) return true;
    const hay = fold(`${c.name} ${c.description} ${c.category} ${c.id}`);
    return words.every((w) => hay.includes(w));
  });
}

/** The groups present in a list, in the catalogue's order, with how many entries each holds. */
export function categoriesOf(list: AppCatalogEntry[]): { key: string; n: number }[] {
  const n = new Map<string, number>();
  for (const c of list) n.set(categoryOf(c), (n.get(categoryOf(c)) ?? 0) + 1);
  const rank = (k: string) => (k === "channels" ? "0" : k === "native" ? "1" : "2" + k);
  return [...n.entries()].sort(([a], [b]) => rank(a).localeCompare(rank(b))).map(([key, count]) => ({ key, n: count }));
}
