import { attachmentAt, botPathOf, isInlineImage, readLibraryFile, storeBytes } from "../computer.js";
import { operatorBlock, toolRefusal, unitEstimate } from "../hosted.js";
import { tr } from "../i18n.js";
import { countImage, imageCapRefusal } from "../imagecap.js";
import { editApiOf, editImage, EditRefused, OPENAI_EDIT_IMAGES_MAX, XAI_EDIT_REFS_MAX, type Picture } from "../imageedit.js";
import { alwaysAllowed, costNote, imageCost, refundNotice } from "../mediacost.js";
import { imageServiceFor } from "../mediakeys.js";
import { bots, clip, rows } from "../store.js";
import { pendingPlanBlock } from "../studiopaidguard.js";
import { idemKeyOf, release, reserve, settle } from "../thirdparty.js";
import type { BuiltinTool, ToolContext } from "./tools.js";

/**
 * MED03 — image_edit: retouch a picture of the bot's library with the account's image service (imageedit.ts: OpenAI or
 * xAI edits, mask where documented, reference pictures), with the same money rules as image_generate: the price card
 * (« Always » only for a known small price), a spend reservation settled after, the hosted plan's check for the server's
 * keys, the daily image cap (imagecap.ts), the « généré par IA » label, and the source picture named in the result.
 */
const libraryPath = (p: string) => p.trim().replace(/^(~|\/root)\/files\//, "").replace(/^\.\//, "");
function picture(c: ToolContext, ref: unknown, what: string): Picture & { name: string } | string {
  if (typeof ref !== "string" || !ref.trim()) return `Give the ${what} as a path in your library.`;
  const att = attachmentAt(c.bot.id, libraryPath(ref));
  if (!att || !isInlineImage(att.mime)) return `There is no picture at ${ref} in your library (PNG, JPEG or WebP).`;
  if (att.size > 20_000_000) return `The ${what} is too large (20 MB at most).`;
  return { mime: att.mime, data: readLibraryFile(c.bot.id, att.path), name: att.path };
}

const editTool: BuiltinTool = {
  spec: {
    name: "image_edit",
    description: `Edit a picture of your library with the picture service: change part of it, add or remove something, change its style, or combine it with reference pictures (refer to them as <IMAGE_0> for the picture, <IMAGE_1>… for the references). A mask (a PNG whose transparent area is what may change) works only with an OpenAI key. The result is a new picture saved in your library and shown to the user. It costs money: the user approves the price first.`,
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What to change, precisely (and what must stay the same)" },
        image: { type: "string", description: "Path of the picture to edit, in your library" },
        mask: { type: "string", description: "Optional: path of a PNG mask the same size, transparent where the change goes (OpenAI only)" },
        references: { type: "array", items: { type: "string" }, description: `Optional: paths of reference pictures (at most ${XAI_EDIT_REFS_MAX} with xAI, ${OPENAI_EDIT_IMAGES_MAX - 1} with OpenAI)` },
        filename: { type: "string", description: "Short file name without extension" },
        studio_project: { type: "string", description: "When the picture is for a video studio project, its artifact-video-… name (refused while its plan is not approved)" },
      },
      required: ["prompt", "image"],
    },
  },
  activity: "saving", label: "Editing an image", audited: true, group: "images",
  gate: (a, ctx) => {
    const owner = bots.byId(ctx.botId);
    if (!owner || !imageServiceFor(owner.userId) || pendingPlanBlock(ctx.botId, a.studio_project)) return null; // refused in run, no card
    const cost = imageCost();
    const ok = alwaysAllowed(cost);
    return { key: `image_edit: ${owner.name}`, title: "Allow {bot} to edit a picture? It is billed by the picture service.", reason: "edit a picture", source: "Paid picture", vars: { cost: cost.usd.toFixed(2) }, note: costNote(cost, "picture"), strict: !ok, once: !ok };
  },
  run: async (a, c) => {
    const loc = c.user.locale;
    const held = pendingPlanBlock(c.bot.id, a.studio_project); if (held) return { content: held.message, isError: true, summary: tr(loc, "approve the video plan first") };
    const svc = imageServiceFor(c.user.id);
    if (!svc) return { content: "No picture service is set up. The user can add their own key in Settings → Keys → Creation.", isError: true };
    if (!editApiOf(svc)) return { content: "The picture service set up here cannot edit pictures (only OpenAI and xAI image keys can). Nothing was sent or charged. Offer to make a new picture with image_generate instead.", isError: true, summary: tr(loc, "no edit") };
    const capped = imageCapRefusal(c.user.id); if (capped) return { content: capped, isError: true, summary: tr(loc, "daily limit") };
    const image = picture(c, a.image, "picture");
    if (typeof image === "string") return { content: image, isError: true };
    const mask = a.mask === undefined || a.mask === "" ? undefined : picture(c, a.mask, "mask");
    if (typeof mask === "string") return { content: mask, isError: true };
    const references: Picture[] = [];
    for (const r of Array.isArray(a.references) ? a.references.slice(0, OPENAI_EDIT_IMAGES_MAX) : []) { const p = picture(c, r, "reference picture"); if (typeof p === "string") return { content: p, isError: true }; references.push(p); }
    if (!svc.ownKey) { const held = operatorBlock(c.user.id); if (held) return { content: toolRefusal(held), isError: true }; }
    const name = String(a.filename ?? "").trim() || "retouche";
    const cost = imageCost();
    const r = reserve({ userId: c.user.id, botId: c.bot.id, tool: "image", provider: svc.ownKey ? "own" : "api", maxUsd: cost.usd, ownKey: svc.ownKey, idemKey: idemKeyOf(c.bot.id, "image_edit", "api", { prompt: String(a.prompt), image: image.name, mask: a.mask ?? null, references: a.references ?? null, filename: name }) });
    if (r.kind === "refused") return { content: r.message, isError: true, summary: tr(loc, "budget refused") };
    if (r.kind === "busy") return { content: "This same edit is still being made. Wait for it; do not start another.", isError: true, summary: tr(loc, "in progress") };
    if (r.kind === "replay") return { content: `${r.result}\n(This is the same request as a moment ago: it was not made or charged again.)`, summary: tr(loc, "same request, not charged again") };
    let out: Awaited<ReturnType<typeof editImage>>;
    try { out = await editImage({ prompt: String(a.prompt), image, mask, references }, svc, c.signal); }
    catch (err) {
      release(r.id);
      if (c.signal.aborted) throw err;
      if (err instanceof EditRefused) return { content: `${err.message} Nothing was sent or charged.`, isError: true, summary: tr(loc, "nothing charged") };
      return { content: refundNotice(`The picture service could not edit it: ${clip(String((err as Error)?.message ?? err), 200)}.`, { reservedUsd: r.reservedUsd }), isError: true, summary: tr(loc, "nothing charged") };
    }
    countImage(c.user.id);
    const ext = out.mime === "image/jpeg" ? "jpg" : out.mime === "image/webp" ? "webp" : "png";
    const att = storeBytes(c.bot.id, "images", `${name}.${ext}`, out.bytes);
    rows.append(c.bot, { kind: "message", role: "assistant", text: "", attachments: [att] });
    bots.bumpUnread(c.bot.id);
    const content = `Edited and shown to the user. Saved as ${botPathOf(att.path)} (edit of ${botPathOf(image.name)}${references.length ? ` with ${references.length} reference picture(s)` : ""}${mask ? ", masked" : ""}, by ${out.api === "xai" ? "xAI" : "OpenAI"}; labelled « généré par IA »). The original is unchanged.`;
    settle(r.id, cost.known ? cost.usd : (!svc.ownKey && unitEstimate("imageUsd")) || cost.usd, content, svc.model, !!svc.ownKey);
    return { content, summary: att.name };
  },
};

/** Offered when the account has an image service (tools.ts assemble). */
export const imageEditTools = (owner: string | undefined): BuiltinTool[] => (imageServiceFor(owner) ? [editTool] : []);
