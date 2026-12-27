import { apply, getPage, pageCount, type Cmd, type GraphicDoc, type Layer } from "./clientshared/graphicdoc.js";
import type { BrandKit } from "./graphicdocs.js";

type Retouch = { page: number; layerIds: string[] };
const protection = (layer: Layer, brand: BrandKit) => layer.locked ? "locked" : layer.type === "image" && brand.logo && layer.src === brand.logo ? "brand-logo" : null;

/** Advisory metadata only: no raster bytes or assertion of visual quality. */
export function reviewGraphic(doc: GraphicDoc, brand: BrandKit) {
  const palette = new Set(brand.colors.map(c => c.value.toLowerCase()));
  return {
    brand: { name: brand.name, logoAvailable: !!brand.logo, colors: brand.colors, fonts: brand.fonts },
    pages: Array.from({ length: pageCount(doc) }, (_, index) => {
      const page = getPage(doc, index);
      return {
        index,
        protected: page.layers.flatMap(layer => { const reason = protection(layer, brand); return reason ? [{ id: layer.id, reason }] : []; }),
        styleReview: page.layers.filter(l => l.type === "text" && l.visible && (
          (brand.fonts.length > 0 && !brand.fonts.includes(l.fontFamily ?? "Inter")) ||
          (palette.size > 0 && !!l.fill && /^#[0-9a-f]{6}$/i.test(l.fill) && !palette.has(l.fill.toLowerCase()))
        )).map(l => l.id),
      };
    }),
  };
}

function retouchRecord(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error(`Invalid ${label}`);
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).some(k => !fields.includes(k))) throw Error(`Unsupported field in ${label}`);
  return obj;
}
const retouchFields = ["name","x","y","width","height","rotation","opacity","visible","shadow","blur","anim"];
const retouchEditable = (type: Layer["type"]) => [...retouchFields, ...(type !== "image" ? ["fill"] : []), ...(type === "text" ? ["text","fontSize","fontFamily"] : [])];
const retouchOps: Record<Cmd["op"], string[]> = {
  add: ["op","page","layer"], update: ["op","page","id","patch"], cropImage: ["op","page","id","crop"],
  remove: ["op","page","id"], move: ["op","page","id","to"], page: ["op","page","width","height","background"],
  resize: ["op","page","width","height","mode"], addPage: ["op","id","name","width","height","background","copyOf"],
  removePage: ["op","page"], movePage: ["op","page","to"], renamePage: ["op","page","name"],
};
const retouchProtectedPage = (doc: GraphicDoc, index: number, brand: BrandKit) => getPage(doc,index).layers.some(l => protection(l,brand));
const retouchBetween = (i: number, from: number, to: number) => i >= Math.min(from,to) && i <= Math.max(from,to);
const retouchIndex = (value: unknown, limit: number) => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= limit) throw Error("Invalid destination");
  return value;
};

/** Companion edits protect the owner's locked layers and exact registered logo. Owner editor stays unchanged.
 * Scoped retouch is intentionally non-destructive: only selected layer updates/crops on one page.
 * The caller persists only after this complete immutable batch succeeds. */
export function applyCompanionEdits(doc: GraphicDoc, commands: readonly unknown[], brand: BrandKit, request: unknown, makeId: () => string, botId: string): GraphicDoc {
  let target: Retouch | undefined;
  if (request !== undefined) {
    const r = retouchRecord(request, ["page","layerIds"], "retouch scope");
    if (typeof r.page !== "number") throw Error("Invalid retouch page");
    const page = getPage(doc,r.page);
    if (!Array.isArray(r.layerIds) || r.layerIds.length < 1 || r.layerIds.length > 30 ||
        r.layerIds.some(id => typeof id !== "string" || !page.layers.some(l => l.id === id)) ||
        new Set(r.layerIds).size !== r.layerIds.length) throw Error("Invalid retouch layers");
    target = { page:r.page, layerIds:r.layerIds };
  }
  let next = doc;
  for (const raw of commands) {
    if (!raw || typeof raw !== "object" || !Object.hasOwn(raw,"op")) throw Error("Invalid command");
    const op = (raw as {op:unknown}).op;
    if (typeof op !== "string" || !Object.hasOwn(retouchOps,op)) throw Error("Unknown command");
    retouchRecord(raw,retouchOps[op as Cmd["op"]],"command");
    let cmd = raw as Cmd;
    const pi = "page" in cmd ? cmd.page ?? 0 : 0;
    if (target && (!(cmd.op === "update" || cmd.op === "cropImage") || pi !== target.page || !target.layerIds.includes(cmd.id))) throw Error("Edit outside retouch scope");
    if (cmd.op === "addPage") {
      // A new page does not alter existing pages; the native reducer validates its contents.
    } else {
      const page = getPage(next,pi);
      if (cmd.op === "add") {
        const input = cmd.layer as Layer;
        if (!input || !["text","rect","ellipse"].includes(input.type)) throw Error("Companions may add text, rect and ellipse layers");
        retouchRecord(input,["id","type","locked",...retouchEditable(input.type)],"layer");
        if (input.locked !== undefined && input.locked !== false) throw Error("Only the owner may lock a layer");
        cmd = { op:"add",page:pi,layer:{ ...input,id:input.id ?? makeId(),visible:input.visible ?? true,locked:false,rotation:input.rotation ?? 0,opacity:input.opacity ?? 1,provenance:{source:"bot",note:botId} } };
      } else if (cmd.op === "update" || cmd.op === "cropImage" || cmd.op === "remove" || cmd.op === "move") {
        const id = cmd.id;
        const layerIndex = page.layers.findIndex(l => l.id === id);
        const layer = page.layers[layerIndex];
        if (!layer) throw Error("Unknown layer");
        if (protection(layer,brand)) throw Error("This layer is protected by the owner or brand");
        if (cmd.op === "update") retouchRecord(cmd.patch,retouchEditable(layer.type),"layer patch");
        if (cmd.op === "move") {
          const to = retouchIndex(cmd.to,page.layers.length);
          if (page.layers.some((l,i) => retouchBetween(i,layerIndex,to) && !!protection(l,brand))) throw Error("Cannot reorder across a protected layer");
        }
      } else if (cmd.op === "resize" || (cmd.op === "page" && (cmd.width !== undefined || cmd.height !== undefined))) {
        if (retouchProtectedPage(next,pi,brand)) throw Error("Cannot resize a page with protected layers");
        if (cmd.op === "resize" && cmd.mode !== undefined && cmd.mode !== "fit" && cmd.mode !== "stretch") throw Error("Invalid resize mode");
      } else if (cmd.op === "removePage") {
        for (let i=pi;i<pageCount(next);i++) if (retouchProtectedPage(next,i,brand)) throw Error("Cannot remove or shift a protected page");
      } else if (cmd.op === "movePage") {
        const to = retouchIndex(cmd.to,pageCount(next));
        for (let i=Math.min(pi,to);i<=Math.max(pi,to);i++) if (retouchProtectedPage(next,i,brand)) throw Error("Cannot reorder a protected page");
      }
    }
    next = apply(next,cmd);
  }
  return next;
}
