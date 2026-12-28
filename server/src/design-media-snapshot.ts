/** Shared private snapshot storage for native and browser-rendered graphic designs. No publish/renders triggered. */
import { createHash } from 'node:crypto';
import { slugOf } from './agent/creations.js';
import { storeExactBytes,readLibraryFile } from './computer.js';
import { addLibraryMedia,social } from './social-service.js';
import { SOCIAL_LOCAL_MEDIA_MAX } from './social-local-policy.js';
import { bots } from './store.js';
export const sha256Of=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
export type DesignMediaDestination='social'|'video';
export type GraphicSnapshotReceipt={ designId:string; version:number; page:number; inputSha256:string; outputSha256:string; width:number; height:number; renderSource:'browser-graphic-canvas' };
function storeOnce(botId:string,rel:string,bytes:Buffer){try{storeExactBytes(botId,rel,bytes);}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||!readLibraryFile(botId,rel).equals(bytes))throw e;}}
export function storeDesignMedia(owner:string,botId:string,d:{title:string;version:number},page:number,bytes:Buffer,destination:DesignMediaDestination,receipt?:GraphicSnapshotReceipt){
 const bot=bots.owned(owner,botId);if(!bot||bot.hidden||bot.kind!=='agent')throw Error('design bot unavailable');
 if(!bytes.length||bytes.length>SOCIAL_LOCAL_MEDIA_MAX)throw Error('design media size');
 const hash=sha256Of(bytes),folder=destination==='video'?'uploads':'designs';
 const rel=`${folder}/${slugOf(d.title).slice(0,30)||'design'}-v${d.version}-p${page+1}-${hash}.png`;
 storeOnce(botId,rel,bytes);
 // A receipt is private and immutable; it describes a browser-rendered output, not a server reproduction of Konva.
 if(receipt){if(receipt.outputSha256!==hash||receipt.version!==d.version||receipt.page!==page)throw Error('invalid graphic receipt');
  const provenance={...receipt,botId,path:rel,bytes:bytes.length,mime:'image/png'};
  storeOnce(botId,`designs/receipt-${receipt.designId}-v${d.version}-p${page+1}-${hash}-${destination}.json`,Buffer.from(JSON.stringify(provenance)));
 }
 if(destination==='video')return {media:{botId,path:rel,title:d.title,mime:'image/png',bytes:bytes.length,sha256:hash},...(receipt?{receipt}: {})};
 const m=addLibraryMedia(owner,botId,rel,true);return {media:{id:m.id,name:m.name,mime:m.mime,kind:m.kind,bytes:m.bytes,source:m.source,url:social.mediaUrl(m)},...(receipt?{receipt}:{})};
}
