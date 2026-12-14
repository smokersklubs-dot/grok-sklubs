import { newId, pageOf, type DesignDocData, type DesignNode } from "./designModel.ts";
import { zoneNode } from "./magicLayers.ts";

// The server's limits (server/src/design-doc.ts LIMITS): checked here first so the owner gets a clear message, not a refused save.
const LIMITS = { nodes: 400, image: 3_000_000, doc: 12_000_000 } as const;
export interface ZoneImage { src: string; x: number; y: number; width: number; height: number; color: string }
export type MagicRefusal = "none" | "too_many" | "too_big";

/**
 * Replaces one image node by one image node per colour zone (same place, same rotation, same stacking spot), in a single
 * new document, so the editor's history makes it ONE undo step. Refuses, without changing anything, what the server
 * would refuse anyway (400 nodes, 3 MB an image, 12 MB a design).
 */
export function splitImageNode(doc: DesignDocData, pageId: string, nodeId: string, zones: ZoneImage[], w: number, h: number, nameOf: (i: number, color: string) => string): { doc: DesignDocData; ids: string[] } | MagicRefusal {
  const page = pageOf(doc, pageId), at = page.nodes.findIndex((n) => n.id === nodeId);
  if (at < 0 || !zones.length) return "none";
  const src = page.nodes[at], total = doc.pages.reduce((s, p) => s + p.nodes.length, 0) - 1 + zones.length;
  if (total > LIMITS.nodes) return "too_many";
  const bytes = zones.reduce((s, z) => s + z.src.length, 0);
  if (zones.some((z) => z.src.length > LIMITS.image) || JSON.stringify(doc).length - (src.src?.length ?? 0) + bytes > LIMITS.doc) return "too_big";
  const ids: string[] = [];
  const made: DesignNode[] = zones.map((z, i) => {
    const id = newId(); ids.push(id);
    return { ...src, ...zoneNode(src, z, w, h), id, type: "image", name: nameOf(i + 1, z.color), src: z.src, locked: false, hidden: src.hidden };
  });
  const nodes = [...page.nodes.slice(0, at), ...made, ...page.nodes.slice(at + 1)];
  return { doc: { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? { ...p, nodes } : p)) }, ids };
}
