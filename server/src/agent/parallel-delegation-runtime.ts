import { bots, rows } from "../store.js";
import { tr } from "../i18n.js";
import { isPaused } from "./loop.js";
import { isPrivateBot } from "./privatebots.js";
import { askRefusal } from "./askrules.js";
import { deliverBotMessage, MAX_HOPS } from "./team.js";
import { BREAKER_LINE, dmChannel, postBudget } from "./roombudget.js";
import { parseParallelDelegations } from "./parallel-delegation.js";
import type { ToolContext, ToolOutput } from "./tools.js";
export function delegateParallel(a:Record<string,unknown>,c:ToolContext):ToolOutput {
let batch: ReturnType<typeof parseParallelDelegations>;
        try { batch = parseParallelDelegations(a); } catch { return { content: "Use 2–8 distinct teammates with nonempty tasks, without bot, message or wait arguments.", isError: true }; }
        const sender = bots.byId(c.bot.id);
        if (c.signal.aborted || !sender || sender.userId !== c.user.id || sender.generation !== c.bot.generation || sender.kind !== "agent" || isPrivateBot(sender.id) || isPaused(sender) || c.depth >= MAX_HOPS) return { content: "Parallel delegation refused. Check current scope, privacy, pause or hop limit. Private bots must use the separately approved single-message path.", isError: true };
        // Preflight every recipient before any writes. Refused targets never enter the queue.
        const roster = bots.list(c.user.id);
        const planned = batch.map(item => {
          const found = roster.filter(b => b.name.trim().toLowerCase() === item.bot.toLowerCase());
          const target = found.length === 1 ? found[0] : null;
          const refusal = !target || target.kind !== "agent" || target.userId !== c.user.id || target.id === sender.id || target.hidden || target.parentId ? "Unknown, ambiguous or ineligible teammate" : isPrivateBot(target.id) ? "Private bot: separate approved message required" : isPaused(target) ? "Paused" : askRefusal(sender, target);
          return { item, target, refusal };
        });
        const result: { bot:string; state:"queued"|"refused"|"uncertain"; reason?:string }[] = [];
        for (const { item, target, refusal } of planned) {
          if (c.signal.aborted || refusal || !target) { result.push({ bot:item.bot, state:"refused", reason:refusal || "Cancelled" }); continue; }
          const channel = dmChannel(sender.id, target.id);
          if (c.origin === "user") postBudget.human(c.user.id, channel);
          const verdict = postBudget.attempt(c.user.id, { channel, botId:sender.id, text:item.message, now:Date.now() });
          if (!verdict.allow) { if (verdict.opened) rows.append(sender, { kind:"notice", tone:"warn", text:tr(c.user.locale, BREAKER_LINE) }); result.push({bot:item.bot,state:"refused",reason:verdict.reason}); continue; }
          // Synchronous enqueue, no awaited recipient turn. Existing lanes and quotas own admission.
          try { deliverBotMessage(sender,target,item.message,c.depth,!!c.tainted,true); result.push({bot:item.bot,state:"queued"}); }
          catch { result.push({bot:item.bot,state:"uncertain",reason:"Check the recipient queue before retrying; delivery may already exist."}); }
        }
        const accepted = result.filter(r => r.state === "queued").length;
        return {content:JSON.stringify({results:result,note:"Accepted requests were queued, not proven running. Reports arrive later. Do not retry refused or uncertain messages automatically."}), summary:`${accepted}/${batch.length} teammates queued`,isError:accepted===0};
}
