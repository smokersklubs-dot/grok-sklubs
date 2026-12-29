// A pinned source index, never an installable connector or proof of a runtime capability.
export type CommunityReference={slug:string;name:string;version:string;packageName:string;sourceUrl:string;packageSha256:string;entrySha256:string;license:"MIT-root-community";qualification:"adaptation_required";connectable:false;executionAvailable:false;providerCost:"not_verified"};
export type CommunityPage={source:"activepieces_community_manifest";sourceCommit:string;licenseUrl:string;licenseSha256:string;sourceCatalogUrl:string;results:CommunityReference[];total:number;nextOffset:number|null};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown,n:number):x is string=>typeof x==="string"&&!!x.trim()&&x.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const sha=(x:unknown,size:number)=>typeof x==="string"&&x.length===size&&/^[a-f0-9]+$/.test(x);
export const COMMUNITY_PAGE_SIZE=6;
export const validCommunityQuery=(q:string)=>/^[\p{L}\p{M}\p{N}_. -]{0,80}$/u.test(q);
export function communityPath(q:string,offset=0){return `/connectors/activepieces/catalog?${new URLSearchParams({q,limit:String(COMMUNITY_PAGE_SIZE),offset:String(offset)})}`;}
const repo="https://github.com/activepieces/activepieces";
function validReference(x:unknown,commit:string):x is CommunityReference{
 return obj(x)&&text(x.slug,100)&&/^[a-z0-9-]+$/.test(x.slug)&&text(x.name,100)&&text(x.version,100)&&/^\d+\.\d+\.\d+$/.test(x.version)&&x.packageName===`@activepieces/piece-${x.slug}`&&x.sourceUrl===`${repo}/tree/${commit}/packages/pieces/community/${x.slug}`&&sha(x.packageSha256,64)&&sha(x.entrySha256,64)&&x.license==="MIT-root-community"&&x.qualification==="adaptation_required"&&x.connectable===false&&x.executionAvailable===false&&x.providerCost==="not_verified";
}
export function parseCommunityPage(x:unknown,offset:number):CommunityPage|null{
 if(!Number.isSafeInteger(offset)||offset<0||offset>9999||!obj(x)||x.source!=="activepieces_community_manifest"||typeof x.sourceCommit!=="string"||!sha(x.sourceCommit,40)||x.licenseUrl!==`${repo}/blob/${x.sourceCommit}/LICENSE`||!sha(x.licenseSha256,64)||x.sourceCatalogUrl!=="https://www.activepieces.com/pieces"||typeof x.total!=="number"||!Number.isSafeInteger(x.total)||x.total<0||x.total>9999||!Array.isArray(x.results))return null;
 const commit=x.sourceCommit;
 if(x.results.length!==Math.min(COMMUNITY_PAGE_SIZE,Math.max(0,x.total-offset))||!x.results.every(r=>validReference(r,commit))||new Set(x.results.map(r=>r.slug)).size!==x.results.length||x.nextOffset!==(offset+COMMUNITY_PAGE_SIZE<x.total?offset+COMMUNITY_PAGE_SIZE:null))return null;
 return x as unknown as CommunityPage;
}
