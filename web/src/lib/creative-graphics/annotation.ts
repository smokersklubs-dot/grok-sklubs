/** Local, source-relative annotations. No document mutation, network access or execution permission. */
export type ImageDimensions={width:number;height:number};
export type AnnotationPoint={x:number;y:number};
export type AnnotationRectangle=AnnotationPoint&ImageDimensions;
export const MAX_ANNOTATION_PIXELS=12_000_000;
export const MAX_ANNOTATION_TEXT=2000;
const image=/^data:image\/(?:png|jpeg|webp);base64,([a-z0-9+/]+={0,2})$/i;
export function annotationSource(src:string):boolean{if(src.length>=6_000_000||src.length<=23)return false;const m=image.exec(src);return !!m&&m[1].length%4===0;}
export function annotationDimensions(s:ImageDimensions):boolean{return Number.isSafeInteger(s.width)&&Number.isSafeInteger(s.height)&&s.width>0&&s.height>0&&s.width<=8000&&s.height<=8000&&s.width*s.height<=MAX_ANNOTATION_PIXELS;}
export function validAnnotationRect(r:AnnotationRectangle,s:ImageDimensions):boolean{return annotationDimensions(s)&&[r.x,r.y,r.width,r.height].every(Number.isSafeInteger)&&r.x>=0&&r.y>=0&&r.width>0&&r.height>0&&r.x+r.width<=s.width&&r.y+r.height<=s.height;}
const clip=(v:number)=>Math.max(0,Math.min(1,v));
export function annotationRectangle(a:AnnotationPoint,b:AnnotationPoint,s:ImageDimensions):AnnotationRectangle|null{
 if(!annotationDimensions(s)||![a.x,a.y,b.x,b.y].every(Number.isFinite)||clip(a.x)===clip(b.x)||clip(a.y)===clip(b.y))return null;
 const x=Math.floor(clip(Math.min(a.x,b.x))*s.width), y=Math.floor(clip(Math.min(a.y,b.y))*s.height);
 const r={x,y,width:Math.ceil(clip(Math.max(a.x,b.x))*s.width)-x,height:Math.ceil(clip(Math.max(a.y,b.y))*s.height)-y};
 return validAnnotationRect(r,s)?r:null;
}
export function createAnnotationMask(size:ImageDimensions,r:AnnotationRectangle):string{
 if(!validAnnotationRect(r,size))throw Error('Invalid selection');
 const c=document.createElement('canvas');c.width=size.width;c.height=size.height;
 const ctx=c.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,size.width,size.height);ctx.clearRect(r.x,r.y,r.width,r.height);
 return c.toDataURL('image/png');
}
export async function annotationRequest(src:string,mask:string,size:ImageDimensions,r:AnnotationRectangle,instruction:string){
 const prompt=instruction.trim();
 if(!annotationSource(src)||!mask.startsWith('data:image/png;base64,')||!annotationSource(mask)||!validAnnotationRect(r,size)||!prompt||prompt.length>MAX_ANNOTATION_TEXT)throw Error('Invalid annotation');
 const sourceBytes=Uint8Array.from(atob(src.slice(src.indexOf(',')+1)),c=>c.charCodeAt(0));
 const digest=await crypto.subtle.digest('SHA-256',sourceBytes);
 return { schema:'ollobu.image-annotation.v1',status:'prepared-not-executed',source:{...size,dataUrl:src,sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')},selection:{...r},instruction:prompt,mask:{...size,dataUrl:mask,transparentArea:'editable',opaqueArea:'protected'},compatibility:{tool:'image_edit',maskProvider:'openai',execution:'not-authorized'} } as const;
}
