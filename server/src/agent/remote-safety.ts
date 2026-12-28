/** MCP annotations describe a tool; they are not permission or trusted proof of its effects. */
export const remoteWords = (name:string) => name.split(/[^a-zA-Z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean).map(w=>w.toLowerCase());
const READ = new Set(["get","list","search","fetch","find","read","retrieve","query","lookup","check","describe","view","count","show"]);
export const looksLikeRead = (name:string) => remoteWords(name).some(w=>READ.has(w));
export type RemoteRisk = "pay"|"delete"|"send"|"publish"|"submit"|"book"|"destructive";
/** Conservative lexical veto: a read-shaped noun cannot cancel a committing verb. Never an allowlist. */
export function remoteNameRisk(name:string):RemoteRisk|null {
 const words=remoteWords(name), has=(...keys:string[])=>keys.some(k=>words.includes(k)),read=looksLikeRead(name);
 if(has("execute","exec","eval","evaluate","invoke","run","bash","shell","workbench","command","start","launch","trigger","dispatch","perform","wipe","reset") || /^COMPOSIO_(?:MULTI_EXECUTE_TOOL|REMOTE_(?:BASH_TOOL|WORKBENCH)|MANAGE_CONNECTIONS)$/i.test(name))return "destructive";
 if(has("charge","pay","buy","purchase","checkout","refund")||has("payment","payments","billing","credit","credits")&&has("create","update","confirm","authorize","capture","transfer","spend","debit"))return "pay";
 if(has("delete","remove","destroy","erase","purge","trash","cancel"))return "delete";
 if(has("send","forward","reply","notify")||/^make_(?:conversation_)?call$/i.test(name))return "send";
 if(has("publish","post","tweet","deploy"))return "publish";
 if(has("submit","confirm","sign","commit","merge","approve"))return "submit";
 if(has("book","reserve")||has("create","update")&&has("booking","reservation"))return "book";
 if(has("generate","render","upscale","transcribe","synthesize")&&!read)return "destructive"; // a provider action may consume credits
 return null;
}
export function remoteExactRisk(r:{remoteName:string;readOnly:boolean;destructive?:boolean;native?:unknown}):RemoteRisk|null {
 if(r.native)return null;
 const read=looksLikeRead(r.remoteName),words=remoteWords(r.remoteName);
 // Existing commonplace drafts/record edits can still use their policies, but an opaque action name or a contradictory
 // read classification must ask. This is not a declaration that all read-shaped MCP endpoints are harmless.
 const ordinary=words.some(w=>["draft","create","update","add","edit","rename","label","tag","archive","move","set"].includes(w));
 return remoteNameRisk(r.remoteName) ?? (r.destructive || (read!==r.readOnly) || (!read&&!ordinary) ? "destructive" : null);
}
