/** The single Design address. A legacy studio link is an alias, not a second editor. */
export function isDesignAddress(search: string): boolean {
  const p = new URLSearchParams(search);
  return p.get("view") === "design" || p.get("studio") === "design";
}
export function designIdFromAddress(search: string): string | null {
  if (!isDesignAddress(search)) return null;
  const id = new URLSearchParams(search).get("design");
  return id && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}
export function designSearch(id: string | null): string {
  const p = new URLSearchParams({ view: "design" });
  if (id && /^[A-Za-z0-9_-]{1,128}$/.test(id)) p.set("design", id);
  return `?${p}`;
}
// A mounted editor owns its leave check. Never keep another account's draft or confirmation callback.
let guard: { account: string; id: string; allow: () => boolean } | null = null;
export function registerDesignLeave(account: string, id: string, allow: () => boolean): () => void {
  const entry = { account, id, allow }; guard = entry;
  return () => { if (guard === entry) guard = null; };
}
export function mayLeaveDesign(account?: string): boolean { return !guard || guard.account !== account || guard.allow(); }
export function activeDesignId(account?: string): string | null { return guard && guard.account === account ? guard.id : null; }

/** Old graphic documents have UUIDs; native editable models use dsg_* IDs. Never fall back to another project on failure. */
export const isGraphicDesignId=(id: string):boolean=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export type DesignCatalogEntry={id:string;title:string;studio:string;version:number;updatedAt:number;engine:"native"|"graphic";thumb?:string};
export function combineDesignCatalog(native: readonly {id:string;title:string;studio:string;version:number;updatedAt:number;thumb?:string}[], graphic: readonly {id:string;title:string;version:number;updatedAt:number}[]):DesignCatalogEntry[]{
 return [...native.map(d=>({...d,engine:"native" as const})),...graphic.filter(d=>isGraphicDesignId(d.id)).map(d=>({...d,studio:"graphic",engine:"graphic" as const}))].sort((a,b)=>b.updatedAt-a.updatedAt || a.id.localeCompare(b.id));
}
