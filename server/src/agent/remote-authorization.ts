import { remoteExactRisk } from "./remote-safety.js";
import { coerceForApp } from "./appenvelope.js";
import { actionHashFor } from "./executions.js";
import { policies, redactSecrets } from "../store.js";
import { tr } from "../i18n.js";
import { QUOTE_ARG } from "./grounding.js";
import type { Grant } from "../shared.js";
import type { Risk } from "../native/tools.js";
import type { ToolUseBlock } from "../llm/index.js";
import type { RemoteTool, Turn, Verdict } from "./loop.js";

export const hasExactRemote=(turn:Pick<Turn,"remote">,name:string):boolean=>{const target=turn.remote.get(name);return !!target&&!!remoteExactRisk(target);};

/** Strict consent on provider actions, regardless of trust, reviewer, hints or previous policies. */
export function judgeExactRemote(turn:Turn,call:ToolUseBlock,remote:RemoteTool,key:string):Verdict|null {
  if(!remoteExactRisk(remote))return null;
  const {bot,user}=turn,loc=user.locale,action=remote.remoteName.replace(/[_-]+/g," ");
  const {[QUOTE_ARG]:_quote,...input}=call.input;
  const args=JSON.stringify(coerceForApp(turn.tools??[],{...call,input}),null,2);
  if(!remote.connectorId||args.length>6000||redactSecrets(user.id,args)!==args)return {kind:"block"};
  return {kind:"ask",policyKey:key,title:tr(loc,"Allow {bot} to use {app}: {action}?",{bot:bot.name,app:remote.connectorName,action}),reason:tr(loc,"use {app}: {action}",{app:remote.connectorName,action}),source:remote.connectorName,note:`Connection: ${remote.connectorId}\n${args}`,once:true,fixed:true};
}

/** The same fence runs immediately before dispatch, including after connecting or OAuth refresh. */
export function exactRemoteFence(turn:Turn,call:ToolUseBlock,approvedHash:string):(()=>void)|undefined {
  const remote=turn.remote.get(call.name);
  if(!remote||!remoteExactRisk(remote))return undefined;
  return ()=>{if(turn.signal.aborted||!approvedHash||approvedHash!==actionHashFor(turn,call)||policies.get(turn.user.id,`${remote.connectorName}: ${remote.remoteName}`)==="blocked")throw new Error("Provider authorization changed; no action was performed.");};
}
export function exactRemoteGrantCurrent(turn:Turn,call:ToolUseBlock,grant:Grant|undefined,hash:string):boolean {
  const fence=exactRemoteFence(turn,call,hash);if(!fence)return true;
  if(grant?.by!=="approval"&&grant?.by!=="retry")return false;
  try{fence();return true;}catch{return false;}
}

/**
 * Built-in app accounts. Reads run freely (what they bring back is outside content). A draft or a reaction asks only a
 * careful bot. Sending, labelling, archiving, creating, moving, deleting, uploading and posting ask like a connector
 * write — a trusted bot may go ahead — but once the turn has read outside content they always ask, whatever was allowed
 * before: an email or a message the bot just read may be trying to make it send something.
 */
export function judgeNative(turn: Turn, key: string, policy: string | null, account: string, action: string, risk: Risk): Verdict {
  const { bot, user } = turn;
  const loc = user.locale;
  if (policy === "blocked") return { kind: "block" };
  const what = action.replace(/_/g, " ");
  const ask: Verdict = { kind: "ask", policyKey: key, title: tr(loc, "Allow {bot} to use {app}: {action}?", { bot: bot.name, app: account, action: what }), reason: tr(loc, "use {app}: {action}", { app: account, action: what }), source: account };
  if (risk === "read") return policy === "needs_approval" ? { ...ask, fixed: true } : { kind: "allow" };
  if (policy === "needs_approval") return { ...ask, fixed: true };
  if (risk === "safe") return bot.autonomy === "careful" && policy !== "always_allow" ? ask : { kind: "allow" };
  if (turn.tainted) return { ...ask, title: tr(loc, "{bot} has read outside content. Allow it to use {app}: {action}?", { bot: bot.name, app: account, action: what }), source: tr(loc, "Outside content") };
  if (policy === "always_allow") return { kind: "allow" };
  return bot.autonomy === "trusted" ? { kind: "allow" } : ask;
}
