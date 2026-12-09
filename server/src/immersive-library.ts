// WD02.4 tranche 2: ephemeral, account-scoped raster library. Not a persistent asset store.
import { randomUUID } from "node:crypto";
import { applyAlphaMask, optimizeRaster, IMAGE_LIMITS, identifyRaster } from "./immersive-assets.js";

type Options = Parameters<typeof optimizeRaster>[1];
type Raster = Awaited<ReturnType<typeof optimizeRaster>>;
export type VisualAsset = Omit<Raster, "data"> & { id: string; createdAt: number; expiresAt: number };
type Entry = { meta: VisualAsset; data: Buffer; owner: string };
type Limits = { accountBytes: number; totalBytes: number; accountCount: number; ttlMs: number; globalJobs: number };
export class VisualLibraryError extends Error {
  constructor(public status: 400|404|413|429, message: string) { super(message); }
}
const DEFAULTS: Limits = { accountBytes: 16*1024*1024,totalBytes: 64*1024*1024,accountCount:32,ttlMs:30*60*1000,globalJobs:2 };

export class ImmersiveLibrary {
  private entries = new Map<string,Entry>();
  private active = new Set<string>();
  private canceled = new Set<string>();
  private readonly limits: Limits;
  constructor(limits: Partial<Limits>={},private readonly now=Date.now) {
    this.limits={...DEFAULTS,...limits};
    if(Object.values(this.limits).some(n=>!Number.isSafeInteger(n)||n<=0))throw new TypeError("Invalid asset library limits");
  }
  private owner(owner:string) {
    if(typeof owner!=="string"||!owner||owner.length>128)throw new VisualLibraryError(400,"Invalid account");
  }
  private prune() {
    const now=this.now();
    for(const [id,e] of this.entries)if(e.meta.expiresAt<=now)this.entries.delete(id);
  }
  private lookup(owner:string,id:string) {
    this.owner(owner);this.prune();const e=this.entries.get(id);
    if(!e||e.owner!==owner)throw new VisualLibraryError(404,"Asset not found");
    return e;
  }
  list(owner:string): VisualAsset[] {
    this.owner(owner);this.prune();
    return [...this.entries.values()].filter(e=>e.owner===owner).map(e=>({...e.meta}));
  }
  read(owner:string,id:string) {
    const e=this.lookup(owner,id);
    return {meta:{...e.meta},data:Buffer.from(e.data)};
  }
  remove(owner:string,id:string) {
    this.lookup(owner,id);this.entries.delete(id);
  }
  clear(owner:string) {
    this.owner(owner);
    for(const [id,e] of this.entries)if(e.owner===owner)this.entries.delete(id);
    if(this.active.has(owner))this.canceled.add(owner);
  }
  private put(owner:string,r:Raster):VisualAsset {
    this.prune();
    const account=this.list(owner);
    if(r.bytes>this.limits.accountBytes||r.bytes>IMAGE_LIMITS.bytes)throw new VisualLibraryError(413,"Asset too large");
    if(account.length>=this.limits.accountCount||account.reduce((n,e)=>n+e.bytes,0)+r.bytes>this.limits.accountBytes||
       [...this.entries.values()].reduce((n,e)=>n+e.meta.bytes,0)+r.bytes>this.limits.totalBytes)throw new VisualLibraryError(429,"Asset library quota reached");
    const {data,...properties}=r;
    const createdAt=this.now(),id=randomUUID(),meta={...properties,id,createdAt,expiresAt:createdAt+this.limits.ttlMs};
    this.entries.set(id,{owner,meta,data:Buffer.from(data)});
    return {...meta};
  }
  private async job(owner:string,fn:()=>Promise<Raster>):Promise<VisualAsset> {
    this.owner(owner);this.prune();
    if(this.active.has(owner)||this.active.size>=this.limits.globalJobs)throw new VisualLibraryError(429,"Image processor busy");
    if(this.list(owner).length>=this.limits.accountCount)throw new VisualLibraryError(429,"Asset library quota reached");
    this.active.add(owner);
    try {
      const result=await fn();
      if(this.canceled.has(owner))throw new VisualLibraryError(404,"Asset job discarded");
      return this.put(owner,result);
    } finally {this.active.delete(owner);this.canceled.delete(owner);}
  }
  async upload(owner:string,input:Buffer,options:Options):Promise<VisualAsset> {
    // Reject oversized/unsupported bytes before native decoding.
    identifyRaster(input);
    return this.job(owner,()=>optimizeRaster(input,options));
  }
  async mask(owner:string,id:string,mask:Uint8Array,width:number,height:number):Promise<VisualAsset> {
    const e=this.lookup(owner,id);
    // AVIF is an output-only format in the current raster decoder.
    if(e.meta.format==="avif")throw new VisualLibraryError(400,"AVIF is export-only; use PNG or WebP to edit");
    if(width!==e.meta.width||height!==e.meta.height)throw new VisualLibraryError(400,"Mask dimensions mismatch");
    return this.job(owner,()=>applyAlphaMask(e.data,mask,width,height));
  }
}
