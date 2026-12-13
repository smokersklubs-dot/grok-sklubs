/** Until remote publishing is qualified, only these existing native local routes are admitted. */
export function localSocialAllowed(method:string,path:string):boolean{
 const p=path.replace(/^\/api(?=\/)/,"");
 if(method==="GET")return ["/social/overview","/social/posts","/social/campaigns","/social/library","/social/media","/social/audit"].includes(p)||/^\/social\/posts\/[A-Za-z0-9_-]+$/.test(p)||/^\/social\/media\/[A-Za-z0-9_-]+\/preview$/.test(p);
 if(method==="POST")return ["/social/posts","/social/campaigns","/social/media"].includes(p);
 if(method==="PUT"||method==="DELETE")return /^\/social\/(posts|campaigns)\/[A-Za-z0-9_-]+$/.test(p);
 return false;
}
export const SOCIAL_LOCAL_MEDIA_MAX = 30*1024*1024;
export function isLocalSocialMime(mime:string):boolean{
 return ["image/jpeg","image/png","image/gif","image/webp","image/avif","video/mp4","video/webm","video/quicktime"].includes(mime);
}

/** The local-only release must not perform background provider calls either.
 * Change this policy only with qualified remote routes and tenant/network authorization.
 */
export const socialRemoteEnabled = (): boolean => false;
