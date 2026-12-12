/** Local navigation only: do not modify the query sent to server search. */
export function foldNavigation(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
export function matchesNavigation(value: string, query: string): boolean {
  const haystack = foldNavigation(value);
  return foldNavigation(query).trim().split(/\s+/).every(term => haystack.includes(term));
}
export function navigationIndex(index: number, count: number): number {
  return count <= 0 ? 0 : Math.max(0, Math.min(index, count - 1));
}
