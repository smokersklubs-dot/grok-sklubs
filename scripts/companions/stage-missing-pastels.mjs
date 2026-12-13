// Generate REVIEW CANDIDATES only, from approved static artwork. Never writes to runtime.
import { createRequire } from 'node:module';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { dirname,join,resolve,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {COMPANION_SHAPES,COMPANION_IDS} from '../../server/src/companions.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sharp=createRequire(join(root,'server/package.json'))('sharp');
if(!process.argv[2]) throw Error('New external staging directory required');
const dest=resolve(process.argv[2]), rel=relative(root,dest);
assert.ok(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep));
const source=join(root,'web/public/companions/256');
const refs={jaune:['capsule-jaune','etoile-jaune','eclair-jaune'],peche:['cube-peche','galet-peche'],corail:['coeur-corail','flamme-corail'],lilas:['champignon-lilas','fantome-lilas']};
const existing=new Set(COMPANION_IDS);
const missing=COMPANION_SHAPES.flatMap(s=>Object.keys(refs).map(c=>({shape:s,color:c,id:s+'-'+c}))).filter(x=>!existing.has(x.id));
assert.equal(missing.length,63);
const hash=b=>createHash('sha256').update(b).digest('hex');
function hsl(r,g,b){
 r/=255;g/=255;b/=255;
 const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
 if(!d)return [0,0,l];
 const s=d/(1-Math.abs(2*l-1));
 const h=max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
 return [h*60,s,l];
}
function rgb(h,s,l){
 h=(h%360+360)%360;
 const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;
 const a=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
 return a.map(v=>Math.round((v+m)*255));
}
const med=a=>{a.sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};
const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v));
const hueDelta=(h,k)=>((h-k+540)%360)-180;
async function load(id){
 assert.ok(existing.has(id),'Unknown approved source '+id);
 const bytes=await readFile(join(source,id+'.webp'));
 const {data,info}=await sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 assert.equal(info.width,256);assert.equal(info.height,256);assert.equal(info.channels,4);
 return {bytes,data,info};
}
function sample(data){
 const hues=[],sats=[],lights=[];
 for(let i=0;i<data.length;i+=4){
  const [h,s,l]=hsl(data[i],data[i+1],data[i+2]);
  if(data[i+3]>=240 && s>.18 && l>.28 && l<.87){hues.push(h);sats.push(s);lights.push(l);}
 }
 assert.ok(hues.length>100,'Not enough fur samples');
 // Circular hue average avoids discontinuity for coral around red.
 const a=hues.reduce((v,h)=>v+Math.cos(h*Math.PI/180),0),b=hues.reduce((v,h)=>v+Math.sin(h*Math.PI/180),0);
 return {h:(Math.atan2(b,a)*180/Math.PI+360)%360,s:med(sats),l:med(lights)};
}
const palette={};
for(const [color,ids] of Object.entries(refs)){
 const samples=[];for(const id of ids){const f=await load(id);samples.push({...sample(f.data),id,sha256:hash(f.bytes)});}
 const a=samples.reduce((v,p)=>v+Math.cos(p.h*Math.PI/180),0),b=samples.reduce((v,p)=>v+Math.sin(p.h*Math.PI/180),0);
 palette[color]={h:(Math.atan2(b,a)*180/Math.PI+360)%360,s:med(samples.map(p=>p.s)),l:med(samples.map(p=>p.l)),sources:samples};
}
await mkdir(dest,{recursive:false});for(const px of [96,256])await mkdir(join(dest,String(px)));
const report=[];
for(const {shape,color,id} of missing){
 const base=shape+'-violet',f=await load(base),from=sample(f.data),to=palette[color],out=Buffer.from(f.data);
 let changed=0;
 for(let i=0;i<out.length;i+=4){
  if(!out[i+3])continue;
  const [h,s,l]=hsl(out[i],out[i+1],out[i+2]);
  const d=hueDelta(h,from.h);
  // Only violet fur; neutral eyes, mouth, highlights and shadows retain original pixels.
  const weight=clamp((s-.12)/.12)*clamp((l-.16)/.14)*clamp((65-Math.abs(d))/30);
  if(!weight)continue;
  const next=rgb(to.h+d,clamp(s*to.s/Math.max(.15,from.s)),clamp(l+(to.l-from.l)*clamp((l-.1)/.4)));
  for(let k=0;k<3;k++)out[i+k]=Math.round(out[i+k]*(1-weight)+next[k]*weight);
  changed++;
 }
 assert.ok(changed>100);
 for(let i=3;i<out.length;i+=4)assert.equal(out[i],f.data[i]);
 const outputs={};
 for(const [px,q] of [[96,76],[256,72]]){
  const b=await sharp(out,{raw:f.info}).resize(px,px,{kernel:'lanczos3'}).webp({quality:q,alphaQuality:100,effort:6}).toBuffer();
  const m=await sharp(b).metadata();assert.equal(m.width,px);assert.equal(m.height,px);assert.ok(m.hasAlpha);
  await writeFile(join(dest,String(px),id+'.webp'),b,{flag:'wx'});
  outputs[px]={sha256:hash(b),bytes:b.length};
 }
 report.push({id,base,baseSha256:hash(f.bytes),changed,outputs,status:'recolored-candidate-not-original-not-approved'});
}
await writeFile(join(dest,'pastel-candidates.json'),JSON.stringify({palette,variants:report},null,2)+'\n',{flag:'wx'});
console.log('63 recolored candidates, 126 WebP files; no catalogue changes or artistic approval.');
