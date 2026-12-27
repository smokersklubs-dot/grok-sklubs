import type { RowBody } from "../shared.js";

/** Only explicitly quiet technical background receipts are omitted from conversation layout.
 * They remain unchanged in the stored transcript and diagnostics. Warnings and other
 * events (calls, results, actions and celebrations) must never be swallowed by a quiet flag. */
export function isQuietChatReceipt(body: RowBody): boolean {
  return body.kind === "event" && body.quiet === true && body.tone !== "warn" &&
    (body.event === "progress" || body.event === "routine") && !body.undo && !body.cmd && !body.call && !body.gem;
}
