import { isNetworkId } from "./social-types.js";
/** Until remote publishing is qualified, only these existing native local routes are admitted. */
export function localSocialAllowed(method:string,path:string):boolean{
 const p=path.replace(/^\/api(?=\/)/,"");
 if(/^\/social\/(signatures|feeds)(\/[A-Za-z0-9_-]+(\/check)?)?$/.test(p))return method==="GET"||method==="POST"||method==="PUT"||method==="DELETE"; // SO15: drafts only, never a network write
 if(method==="GET")return ["/social/overview","/social/posts","/social/campaigns","/social/library","/social/media","/social/audit"].includes(p)||/^\/social\/posts\/[A-Za-z0-9_-]+$/.test(p)||/^\/social\/media\/[A-Za-z0-9_-]+\/preview$/.test(p);
 if(method==="POST")return ["/social/posts","/social/campaigns","/social/media"].includes(p);
 if(method==="PUT"||method==="DELETE")return /^\/social\/(posts|campaigns)\/[A-Za-z0-9_-]+$/.test(p);
 return false;
}
export const SOCIAL_LOCAL_MEDIA_MAX = 30*1024*1024;
export function isLocalSocialMime(mime:string):boolean{
 return ["image/jpeg","image/png","image/gif","image/webp","image/avif","video/mp4","video/webm","video/quicktime"].includes(mime);
}

/**
 * Remote publishing (provider calls, OAuth, the publisher worker, the public media route) stays OFF by default.
 * It turns on when SOCIAL_REMOTE_NETWORKS lists the networks allowed (e.g. "facebook,instagram_login"), on a private
 * or a public server alike (owner decision, 14 Dec 2026: the sign-up guard was lifted). Unknown names are ignored; an
 * empty list keeps everything local.
 */
export function socialRemoteNetworks(env: Record<string, string | undefined> = process.env): string[] {
 return [...new Set((env.SOCIAL_REMOTE_NETWORKS ?? "").split(",").map((x) => x.trim()).filter((x) => isNetworkId(x) && (x !== "sandbox" || env.SOCIAL_SANDBOX === "1")))];
}
export const socialRemoteEnabled = (env: Record<string, string | undefined> = process.env): boolean => socialRemoteNetworks(env).length > 0;
export const socialRemoteNetworkAllowed = (network: string, env: Record<string, string | undefined> = process.env): boolean => socialRemoteNetworks(env).includes(network);
/** With remote on, every Social route is admitted, but a route naming a network must name an allowed one. */
export function remoteSocialAllowed(method: string, path: string, env: Record<string, string | undefined> = process.env): boolean {
 if (!socialRemoteEnabled(env)) return false;
 const p = path.replace(/^\/api(?=\/)/, "");
 if (p.includes("..")) return false;
 const m = /^\/social\/(?:apps|connect)\/([^/]+)$/.exec(p);
 return m ? socialRemoteNetworkAllowed(m[1], env) : true;
}
/** Creating and inspecting drafts is local, independent of provider qualification. */
export const socialAgentToolsEnabled = (): boolean => true;
/** Only the approval request needs the remote publishing mode. No agent can approve or publish. */
export const socialAgentToolAllowed = (name: string): boolean => name !== "social_request_approval" || socialRemoteEnabled();
