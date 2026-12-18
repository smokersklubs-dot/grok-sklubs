/**
 * Design Studio (DS03): what a bot can do with its owner's designs. It can list them, read one (a text description,
 * never the image bytes) and PROPOSE changes. A proposal is never applied by the bot: the owner reviews the diff and
 * the preview in the Design Studio and accepts or rejects it (design-routes.ts). The owner's designs only — the bot's
 * owner is the account the tools run for (ctx.user).
 * Offered to every bot by builtinTools() (agent/tools.ts), in the « pages » family the owner can switch off. Each call
 * first checks that the bot still exists, belongs to ctx.user and is the same generation, so a bot never reaches the
 * designs of another account.
 */
import { checkOps, diffOps } from "./design-ops.js";
import { designs, proposals } from "./design-store.js";
import { describeDoc, DesignDocError } from "./design-doc.js";
import { bots } from "./store.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./agent/tools.js";

/** The bot of this call is still its owner's, unchanged: otherwise no design is reachable. */
const owned = (c: ToolContext) => { const b = bots.byId(c.bot.id); return !c.signal?.aborted && c.bot.userId === c.user.id && !!b && b.userId === c.user.id && b.generation === c.bot.generation; };
const UNAVAILABLE: ToolOutput = { content: "Design unavailable.", isError: true };

export const designTools: BuiltinTool[] = [
  {
    spec: { name: "design_list", description: "List the owner's designs in the Design Studio (id, title, studio, version).", inputSchema: { type: "object", properties: {} } },
    activity: "reading", label: "Reading the designs", group: "pages", parallel: true,
    async run(_a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      if (!owned(c)) return UNAVAILABLE;
      const list = designs.list(c.user.id).slice(0, 50);
      return { content: list.length ? list.map((d) => `${d.id} — “${d.title}” (${d.studio}, v${d.version})`).join("\n") : "The owner has no design yet." };
    },
  },
  {
    spec: { name: "design_read", description: "Read one of the owner's designs: its size, pages and every element (id, type, position, size, colours, text).", inputSchema: { type: "object", properties: { id: { type: "string", description: "The design id from design_list" } }, required: ["id"] } },
    activity: "reading", label: "Reading a design", group: "pages", parallel: true,
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      if (!owned(c)) return UNAVAILABLE;
      const d = designs.get(c.user.id, String(a.id ?? ""));
      if (!d) return { content: "No such design.", isError: true };
      return { content: `“${d.title}” (${d.studio}), version ${d.version}, ${d.doc.width}×${d.doc.height} px, design system ${d.systemId || "none"}.\n${describeDoc(d.doc)}` };
    },
  },
  {
    spec: {
      name: "design_propose",
      description: "Propose changes to one page of an owner's design. Nothing changes until the owner accepts them in the Design Studio (they see each change before → after and a preview). Operations: {op:\"update\",id,set:{x,y,w,h,rotation,opacity,fill,fill2,stroke,strokeWidth,radius,text,fontSize,fontFamily,fontWeight,align,anim,…}}, {op:\"add\",node:{type:\"rect\"|\"ellipse\"|\"text\"|\"line\"|\"polygon\",name,x,y,w,h,fill,text,…}}, {op:\"remove\",id}, {op:\"reorder\",id,to}, {op:\"background\",color}. Colours are #hex.",
      inputSchema: { type: "object", properties: {
        id: { type: "string", description: "The design id" },
        page_id: { type: "string", description: "The page id (design_read shows it); default the first page" },
        summary: { type: "string", description: "One line the owner reads: what the change does and why" },
        ops: { type: "array", items: { type: "object" }, description: "The operations, in order (at most 80)" },
      }, required: ["id", "summary", "ops"] },
    },
    activity: "saving", label: "Proposing a design change", group: "pages",
    async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
      if (!owned(c)) return UNAVAILABLE;
      const d = designs.get(c.user.id, String(a.id ?? ""));
      if (!d) return { content: "No such design.", isError: true };
      const pageId = String(a.page_id ?? d.doc.pages[0].id);
      try {
        const ops = checkOps(a.ops);
        const diff = diffOps(d.doc, pageId, ops);
        const p = proposals.add(c.user.id, d.id, { pageId, ops, summary: String(a.summary ?? "").slice(0, 300), author: c.bot.name, authorBot: c.bot.id })!;
        return { content: `Proposal ${p.id} sent for review (${diff.length} change(s)). Nothing is changed until the owner accepts it in the Design Studio; do not say it is done.`, summary: `${diff.length} change(s) to review` };
      } catch (e) {
        if (e instanceof DesignDocError) return { content: `The operations are not valid (${e.message}). Nothing was proposed.`, isError: true };
        throw e;
      }
    },
  },
];
