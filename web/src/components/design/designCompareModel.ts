import { newId, type DesignDocData } from "./designModel.ts";
import { pageSvg } from "./designSvg.ts";

// Read only: a missing page must never silently become page one.
export function resolveVariant(doc: DesignDocData, pageId: string) {
  const index = doc.pages.findIndex(p => p.id === pageId);
  if (index < 0) throw Error("design.err.page");
  return { index, page: doc.pages[index] };
}

export function initialCompareSlots(doc: DesignDocData, pageId: string): [string, string] {
  const { page } = resolveVariant(doc, pageId);
  return [page.id, doc.pages.find(p => p.id !== page.id)?.id ?? ""];
}

export function variantSvg(doc: DesignDocData, pageId: string): string {
  return pageSvg(doc, resolveVariant(doc, pageId).index);
}

// Native Design uses one canvas size throughout the document. Refuse mismatched historical sizes rather than
// distorting a comparison silently. This is a new editable page of the draft, never a restore of an old version.
export function duplicateVariant(target: DesignDocData, source: DesignDocData, pageId: string, name: string) {
  const { page } = resolveVariant(source, pageId);
  if (target.width !== source.width || target.height !== source.height) throw Error("design.err.size");
  if (target.pages.length >= 40) throw Error("design.err.pages");
  if (target.pages.reduce((sum, p) => sum + p.nodes.length, 0) + page.nodes.length > 400) throw Error("design.err.nodes");
  const used = new Set(target.pages.map(p => p.id));
  const unique = (prefix: string) => {
    let id = newId(prefix);
    while (used.has(id)) id = newId(prefix);
    used.add(id);
    return id;
  };
  const id = unique("p");
  const copy = { ...page, id, name: name.trim().slice(0, 60), nodes: page.nodes.map(n => ({ ...structuredClone(n), id: unique("n") })) };
  const doc = { ...target, pages: [...target.pages, copy] };
  if (JSON.stringify(doc).length > 12_000_000) throw Error("design.err.too_big");
  return { doc, id };
}
