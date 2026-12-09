/** Original, bounded 3D color lookup tables for the native Canvas pipeline.
 * RGB order: red fastest, green next, blue slowest; trilinear interpolation.
 * No external files, shaders, downloads, or mutable frame state. */
export const gradeIds=["grade-cinema","grade-faded","grade-cool"] as const;
export type GradeId=typeof gradeIds[number];
const size=17;
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const curves:Record<GradeId,(r:number,g:number,b:number)=>number[]> = {
 "grade-cinema":(r,g,b)=>{const y=.2126*r+.7152*g+.0722*b,shadow=(1-y)**2,high=y*y;return [r+(r-y)*.12-.07*shadow+.06*high,g+(g-y)*.06+.035*shadow+.01*high,b+(b-y)*.08+.085*shadow-.06*high];},
 "grade-faded":(r,g,b)=>{const y=.2126*r+.7152*g+.0722*b;return [.08+.83*(y+(r-y)*.76)+.025,.07+.84*(y+(g-y)*.76),.08+.79*(y+(b-y)*.76)];},
 "grade-cool":(r,g,b)=>[r*.91,g*.98+.015,b*1.07+.035],
};
const tables=new Map<GradeId,Float32Array>();
function table(id:GradeId){
 let lut=tables.get(id);if(lut)return lut;
 lut=new Float32Array(size**3*3);let i=0;
 for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
  for(const c of curves[id](r/(size-1),g/(size-1),b/(size-1)))lut[i++]=clamp(c);
 }
 tables.set(id,lut);return lut;
}
export function gradePixel(id:GradeId,r:number,g:number,b:number,amount:number,out:number[]){
 sampleLut(table(id),size,r,g,b,amount,out);
}
function sampleLut(lut:Float32Array,size:number,r:number,g:number,b:number,amount:number,out:number[]){
 const last=size-1;
 const x=clamp(r/255)*last,y=clamp(g/255)*last,z=clamp(b/255)*last;
 const x0=Math.floor(x),y0=Math.floor(y),z0=Math.floor(z),x1=Math.min(last,x0+1),y1=Math.min(last,y0+1),z1=Math.min(last,z0+1);
 const tx=x-x0,ty=y-y0,tz=z-z0,ix=(a:number,c:number,d:number)=>((d*size+c)*size+a)*3;
 const i000=ix(x0,y0,z0),i100=ix(x1,y0,z0),i010=ix(x0,y1,z0),i110=ix(x1,y1,z0),i001=ix(x0,y0,z1),i101=ix(x1,y0,z1),i011=ix(x0,y1,z1),i111=ix(x1,y1,z1);
 const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
 for(let c=0;c<3;c++){
  const lo=mix(mix(lut[i000+c],lut[i100+c],tx),mix(lut[i010+c],lut[i110+c],tx),ty);
  const hi=mix(mix(lut[i001+c],lut[i101+c],tx),mix(lut[i011+c],lut[i111+c],tx),ty);
  const original=c===0?r:c===1?g:b;
  out[c]=mix(original,255*mix(lo,hi,tz),clamp(amount));
 }
}

const customCache=new Map<string,Float32Array>();
export function customGradePixel(lut:{size:number;rgb:string},r:number,g:number,b:number,amount:number,out:number[]){
 const key=lut.size+":"+lut.rgb;let table=customCache.get(key);
 if(!table){table=new Float32Array(lut.size**3*3);for(let i=0;i<table.length;i++)table[i]=parseInt(lut.rgb.slice(i*2,i*2+2),16)/255;if(customCache.size>=8)customCache.delete(customCache.keys().next().value!);customCache.set(key,table);}
 sampleLut(table,lut.size,r,g,b,amount,out);
}
