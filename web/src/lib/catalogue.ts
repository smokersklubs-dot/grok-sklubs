/** « Catalogue de bots et compétences » (components/Catalogue.tsx): search and filters, pure (tested in web/scripts/catalogue.test.mjs). */
const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Every word of the query (accents and case ignored) appears somewhere in the parts. */
export function matchesQuery(query: string, parts: string[]): boolean {
  const hay = fold(parts.join(" "));
  return fold(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

interface Filterable { category: string | null }
/** The items of a category ("all": every one) whose texts match the query. */
export function filterItems<T extends Filterable>(items: T[], category: string, query: string, texts: (item: T) => string[]): T[] {
  return items.filter((x) => (category === "all" || x.category === category) && matchesQuery(query, texts(x)));
}

/** The categories, in the given order, that at least one item has. */
export function presentCategories<C extends string>(order: readonly C[], items: Filterable[]): C[] {
  return order.filter((c) => items.some((x) => x.category === c));
}
