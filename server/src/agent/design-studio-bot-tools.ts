import { bots } from "../store.js";
import { RateWindow } from "../hardening.js";
import { botCreateDesign, botEditDesign, botListDesigns, botReadDesign, GraphicDocError, MAX_BOT_COMMANDS, type GraphicDocFull } from "../graphicdocs.js";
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
const view = (d: GraphicDocFull) => ({
  id: d.id, title: d.title, version: d.version, page: { width: d.doc.width, height: d.doc.height, background: d.doc.background },
  updatedBy: d.updatedBy,
  layers: d.doc.layers.map((l) => ({ id: l.id, type: l.type, name: l.name, x: l.x, y: l.y, width: l.width, height: l.height, rotation: l.rotation, opacity: l.opacity, visible: l.visible, locked: l.locked, fill: l.fill, text: l.text, fontSize: l.fontSize })),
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
    spec: { name: "design_list", description: "List the owner's graphic designs (Design Studio) that the owner allowed you to work on: id, title, version, page size, layer count. You never see the other designs.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
    activity: "reading", group: "pages", label: "Listing designs", parallel: true,
    async run(_a, c) { return guarded(c, () => ({ content: JSON.stringify({ designs: botListDesigns(c.user.id, c.bot.id).map((d) => ({ id: d.id, title: d.title, version: d.version, width: d.width, height: d.height, layers: d.layers, updatedBy: d.updatedBy })) }) })); },
  },
  {
    spec: { name: "design_read", description: "Read one design you were allowed on: page size and every layer (id, type, name, position, size, rotation, opacity, visibility, lock, colour, text) plus its version. Read before editing: design_edit needs this exact version.", inputSchema: { type: "object", properties: { id: str }, required: ["id"], additionalProperties: false } },
    activity: "reading", group: "pages", label: "Reading a design", parallel: true,
    async run(a, c) { return guarded(c, () => ({ content: JSON.stringify(view(botReadDesign(c.user.id, c.bot.id, String(a.id)))), summary: "Design read" })); },
  },
  {
    spec: { name: "design_create", description: "Create a new empty graphic design in the owner's Design Studio. You get access to it automatically. Page size in pixels (default 1080x1080; story 1080x1920; landscape 1920x1080). Colours are brand tokens such as var(--bot-bleu-nuit) or #rrggbb.", inputSchema: { type: "object", properties: { title: str, width: int, height: int, background: str }, additionalProperties: false } },
    activity: "writing", group: "pages", label: "Creating a design",
    gate: () => ({ key: "design_create", title: "Allow {bot} to create a new design in your Design Studio?", reason: "Create an editable design", source: "Design Studio", vars: {} }),
    async run(a, c) { return guarded(c, () => ({ content: JSON.stringify(view(botCreateDesign(c.user.id, c.bot.id, a))), summary: "Design created" })); },
  },
  {
    spec: {
      name: "design_edit",
      description: `Change a design you were allowed on, atomically (all commands apply or none). Send the version you read (expectedVersion): if the owner or another change came first you get a conflict, read again. Commands (1 to ${MAX_BOT_COMMANDS}): {op:"add",layer:{type:"text"|"rect"|"ellipse",name,x,y,width,height,fill,text?,fontSize?}} · {op:"update",id,patch:{x,y,width,height,rotation,opacity,visible,locked,fill,text,fontSize,name}} · {op:"move",id,to:index (0 = back)} · {op:"remove",id} · {op:"page",width?,height?,background?}. Images cannot be added by companions. Fill colours: var(--bot-…) tokens or #rrggbb.`,
      inputSchema: { type: "object", properties: { id: str, expectedVersion: int, commands: { type: "array", items: { type: "object" } } }, required: ["id", "expectedVersion", "commands"], additionalProperties: false },
    },
    activity: "writing", group: "pages", label: "Editing a design",
    async run(a, c) { return guarded(c, () => ({ content: JSON.stringify(view(botEditDesign(c.user.id, c.bot.id, String(a.id), a.expectedVersion, a.commands))), summary: "Design updated" })); },
  },
];
