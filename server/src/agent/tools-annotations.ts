import { annotationsText, listAnnotations } from "../annotations.js";
import { clip } from "../store.js";
import { ConvError } from "../convs.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";

/**
 * `annotations` (annotations.ts): read the notes people pinned on this bot's files, pages and screenshots —
 * anchored comments that carry a place (a line, a zone, a selector) with them. Reading only: people write
 * annotations from the app, the bot comes to read them here before acting on a file or a page they concern.
 */
export const annotationTools: BuiltinTool[] = [{
  spec: {
    name: "annotations",
    description: "Read the annotations people pinned on your files, pages and screenshots (anchored notes: a line, a zone, a selector). action \"list\" shows them all for this bot (up to 50, newest last in the text), optionally only the open ones or only those of one target (target_kind \"file\" | \"page\" | \"screenshot\" and its target_ref, exactly as the app shows them). Read them before working on a file or a page someone annotated: they say what to look at, what to avoid, or what was already decided. Resolved annotations are marked as such.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list"], description: "Always \"list\"" },
        target_kind: { type: "string", enum: ["file", "page", "screenshot"], description: "Only annotations of this kind" },
        target_ref: { type: "string", description: "Only annotations on this exact file path, page link or screenshot" },
        open_only: { type: "boolean", description: "Only annotations not yet resolved" },
      },
      required: ["action"],
    },
  },
  activity: "reading", label: "Reading annotations",
  detail: (a) => (typeof a.target_ref === "string" ? clip(a.target_ref, 60) : undefined),
  async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
    if (a.action !== "list") return { content: 'action must be "list".', isError: true, summary: "nothing listed" };
    try {
      const kind = typeof a.target_kind === "string" ? a.target_kind : undefined;
      const ref = typeof a.target_ref === "string" ? a.target_ref : undefined;
      const list = listAnnotations(c.bot, { kind, ref, openOnly: a.open_only === true });
      if (!list.length) return { content: "No annotation matches.", summary: "0 annotation" };
      return { content: annotationsText(c.bot, { kind, ref }), summary: `${list.length} annotation(s)` };
    } catch (e) {
      if (e instanceof ConvError) return { content: `${e.message} Nothing was listed.`, isError: true, summary: "not listed" };
      throw e;
    }
  },
}];
