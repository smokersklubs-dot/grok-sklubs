/** Shared bounded reads for private, project-attached visual assets. */
import {readSync,closeSync} from "node:fs";
import {openLibraryFile} from "./computer.js";
import type {StudioStory} from "./videostudio.js";
import {MAX_VISUAL_BYTES} from "./studio-visual-inspect.js";
export function readStudioVisualAsset(botId:string,story:StudioStory,asset:unknown,signal:AbortSignal){
 if(typeof asset!=="string"||!/^uploads\/[^/\\\x00-\x1f]{1,180}\.(?:png|jpe?g|webp)$/i.test(asset))throw Error("Choose one supported project image.");
 if(!story.scenes.some(s=>s.media===asset)&&!story.clips?.some(s=>s.kind==="visual"&&s.path===asset))throw Error("Image is not attached to this project.");
 signal.throwIfAborted();
 const {fd,size}=openLibraryFile(botId,asset);
 try{
  if(size<1||size>MAX_VISUAL_BYTES)throw Error("Image exceeds analysis limit");
  const bytes=Buffer.alloc(size+1);let at=0;
  while(at<bytes.length){const n=readSync(fd,bytes,at,bytes.length-at,null);if(!n)break;at+=n;}
  if(at!==size)throw Error("Image changed during read");
  return bytes.subarray(0,at);
 }finally{closeSync(fd);}
}
