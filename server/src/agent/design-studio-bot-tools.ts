import { bots } from "../store.js";
import { FONTS, getPage, pageCount } from "../clientshared/graphicdoc.js";
import { RateWindow } from "../hardening.js";
import { botCreateDesign, botEditDesign, botListDesigns, botReadDesign, getBrand, GraphicDocError, MAX_BOT_COMMANDS, type GraphicDocFull, type BrandKit } from "../graphicdocs.js";
import { reviewGraphic } from "../graphic-retouch.js";
import { offerDesignHandoff } from "../design-handoff.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";

/**
 * « Design Studio SKLUBS » for the companions (graphicdocs.ts): list, read, create and edit the account's own graphic
 * designs. A companion reaches only the designs its owner allowed it on (per project), always as its owner, and every
 * edit names the version it read — a stale one is refused instead of overwriting what the owner did meanwhile.
 */
const rate = new RateWindow(30, 60000);
const scope = (c: ToolContext) => {
  const b = bots.byId(c.bot.id);
  if (c.signal.aborted || c.bot.userId !== c.user.id || !b || b.userId !== c.user.id || b.generation !== c.bot.generation) throw new GraphicDocError("Design unavailable", 404);
};
const fail = (message: string): ToolOutput => ({ content: message, isError: true });
/** Layers without any image bytes: enough to reason about the page, never the owner's pictures. */
const layerView = (l: GraphicDocFull["doc"]["layers"][number]) => ({ id: l.id, type: l.type, name: l.name, x: l.x, y: l.y, width: l.width, height: l.height, rotation: l.rotation, opacity: l.opacity, visible: l.visible, locked: l.locked, fill: l.fill, text: l.text, fontSize: l.fontSize, fontFamily: l.fontFamily, crop: l.crop, hasMask: !!l.mask, shadow: l.shadow, blur: l.blur, anim: l.anim });
const view = (d: GraphicDocFull, brand: BrandKit) => ({
  review: reviewGraphic(d.doc, brand),
  id: d.id, title: d.title, version: d.version, updatedBy: d.updatedBy,
  // `page` and `layers` describe the first page (older callers); `pages` lists every page.
  page: { width: d.doc.width, height: d.doc.height, background: d.doc.background },
  layers: d.doc.layers.map(layerView),
  pages: Array.from({ length: pageCount(d.doc) }, (_, i) => { const p = getPage(d.doc, i); return { index: i, name: p.name, width: p.width, height: p.height, background: p.background, layers: p.layers.map(layerView) }; }),
});
async function guarded(c: ToolContext, work: () => ToolOutput): Promise<ToolOutput> {
  try {
    scope(c);
    if (rate.over(c.user.id)) return fail("Too many design operations. Wait a minute.");
    return work();
  } catch (e) {
    if (e instanceof GraphicDocError) return fail(e.message);
    return fail("Design operation failed.");
  }
}
const str = { type: "string" }, int = { type: "integer" };

export const designStudioBotTools: BuiltinTool[] = [
  {
    spec: { name: "canvix_list", description: "List the owner's graphic designs (Design Studio) that the owner allowed you to work on: id, title, version, page size, layer count. You never see the other designs.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
    activity: "reading", group: "pages", label: "Listing designs", parallel: true,
    async run(_a, c) { return guarded(c, () => ({ content: JSON.stringify({ designs: botListDesigns(c.user.id, c.bot.id).map((d) => ({ id: d.id, title: d.title, version: d.version, width: d.width, height: d.height, layers: d.layers, updatedBy: d.updatedBy })) }) })); },
  },
  {
    spec: { name: "canvix_read", description: "Read one design you were allowed on: page size and every layer (id, type, name, position, size, rotation, opacity, visibility, lock, colour, text) plus its version. Includes protected layer IDs and advisory brand palette/font review (not visual QA). Read before editing: canvix_edit needs this exact version.", inputSchema: { type: "object", properties: { id: str }, required: ["id"], additionalProperties: false } },
    activity: "reading", group: "pages", label: "Reading a design", parallel: true,
    async run(a, c) { return guarded(c, () => ({ content: JSON.stringify(view(botReadDesign(c.user.id, c.bot.id, String(a.id)), getBrand(c.user.id))), summary: "Design read" })); },
  },
  {
    spec: { name: "canvix_brand", description: "Read the owner's brand kit: brand name, colours (#rrggbb with a name) and fonts. Use these colours and fonts when you design for the owner. The logo picture is not shown to companions.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
    activity: "reading", group: "pages", label: "Reading the brand kit", parallel: true,
    async run(_a, c) { return guarded(c, () => { const b = getBrand(c.user.id); return { content: JSON.stringify({ name: b.name, hasLogo: !!b.logo, colors: b.colors, fonts: b.fonts }) }; }); },
  },
  {
    spec: { name: "canvix_create", description: "Create a new empty graphic design in the owner's Design Studio. You get access to it automatically. Page size in pixels (default 1080x1080; story 1080x1920; landscape 1920x1080). Colours are brand tokens such as var(--bot-bleu-nuit) or #rrggbb.", inputSchema: { type: "object", properties: { title: str, width: int, height: int, background: str }, additionalProperties: false } },
    activity: "writing", group: "pages", label: "Creating a design",
    gate: () => ({ key: "canvix_create", title: "Allow {bot} to create a new design in your Design Studio?", reason: "Create an editable design", source: "Design Studio", vars: {} }),
    async run(a, c) { return guarded(c, () => { const saved=botCreateDesign(c.user.id,c.bot.id,a); offerDesignHandoff(c,saved); return {content:JSON.stringify(view(saved,getBrand(c.user.id))),summary:"Design created"}; }); },
  },
  {
    spec: {
      name: "canvix_edit",
      description: `Change a design you were allowed on, atomically (all commands apply or none). Send the version you read (expectedVersion): if the owner or another change came first you get a conflict, read again. A design has pages (page 0 is the first); every layer command takes an optional page index (default 0). Commands (1 to ${MAX_BOT_COMMANDS}): {op:"add",page?,layer:{type:"text"|"rect"|"ellipse",name,x,y,width,height,fill,text?,fontSize?,fontFamily?,shadow?:{x,y,blur,color},blur?,anim?:{kind:"fade"|"slide-up"|"slide-left"|"zoom"|"pop",ms,delay}}} · {op:"update",page?,id,patch:{x,y,width,height,rotation,opacity,visible,fill,text,fontSize,fontFamily,shadow,blur,anim,name}} · {op:"cropImage",page?,id,crop:{left,top,right,bottom}} uses whole-source percentage margins (0–99, each opposing pair sums to <100), preserves source and placement; zeros restore the whole image. · {op:"move",page?,id,to:index (0 = back)} · {op:"remove",page?,id} · {op:"page",page?,width?,height?,background?} · {op:"resize",page?,width,height,mode:"fit"|"stretch"} changes the size AND adapts the layout (use it rather than "page" to change a format) · {op:"addPage",name?,width?,height?,background?,copyOf?:pageIndex} · {op:"removePage",page} · {op:"movePage",page,to} · {op:"renamePage",page,name}. Locked layers and exact registered brand logo images cannot be altered; page changes affecting them are refused. For a precise retouch use retouch:{page,layerIds}; only update/cropImage on those layers is accepted, with all other content preserved. Image sources, masks and lock flags cannot be changed by companions; images cannot be added. Fill colours: var(--bot-…) tokens or #rrggbb; fonts: ${FONTS.join(", ")}. canvix_brand gives the owner's brand colours and fonts to use.`,

      inputSchema: { type: "object", properties: { id: str, expectedVersion: int, retouch: { type: "object", properties: { page: int, layerIds: { type: "array", minItems: 1, maxItems: 30, items: str } }, required: ["page", "layerIds"], additionalProperties: false }, commands: { type: "array", items: { type: "object" } } }, required: ["id", "expectedVersion", "commands"], additionalProperties: false },
    },
    activity: "writing", group: "pages", label: "Editing a design",
    async run(a, c) { return guarded(c, () => { const saved=botEditDesign(c.user.id,c.bot.id,String(a.id),a.expectedVersion,a.commands,a.retouch); offerDesignHandoff(c,saved); return {content:JSON.stringify(view(saved,getBrand(c.user.id))),summary:"Design updated"}; }); },
  },
];
