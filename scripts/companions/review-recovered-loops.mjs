// Generate contact sheets from actual recovered files; no retouching or approval.
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sharp=createRequire(join(root,'server/package.json'))('sharp');
const [input,output]=process.argv.slice(2);
assert.ok(input&&output,'Usage: script <recovered companion directory> <new review directory>');
const dest=resolve(output), rel=relative(root,dest);
assert.ok(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep));
const src=resolve(input);
const report=JSON.parse(await readFile(join(src,'report.json'),'utf8'));
assert.match(report.variant,/^[a-z]+-[a-z-]+$/);
const hash=b=>createHash('sha256').update(b).digest('hex');
const rows=report.items.filter(x=>x.status==='converted');
assert.equal(rows.length,16);
const refs=report.references.filter(x=>x.status==='recovered');
assert.ok(refs.length);
const ref=refs[0];
assert.match(ref.filename,/^[a-f0-9-]{36}\.(png|webp|jpg)$/);
const reference=await readFile(join(src,'reference',ref.filename));
assert.equal(hash(reference),ref.sha256);
await mkdir(dest,{recursive:false});
const w=1200,h=1310,cell=88;
const checks=[];
for(const bg of ['#1c1c22','#f2f1ef']){
 const light=bg==='#f2f1ef',fg=light?'#222222':'#f1f1f1';
 const layers=[];
 const texts=[];
 function label(text,x,y,size=16){assert.match(text,/^[a-zA-Z0-9 ._:|/-]+$/);texts.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+fg+'">'+text+'</text>');}
 label(report.variant+' | Original reference and real animation frames',26,30,22);
 label('Original',28,55);
 layers.push({input:await sharp(reference).resize(80,80,{fit:'contain',background:bg}).png().toBuffer(),left:25,top:65});
 label('Source GIF',170,55);label('Converted WebP 256',655,55);
 label('First / middle / last frame',170,77,14);label('First / middle / last frame',655,77,14);
 for(let i=0;i<rows.length;i++){
  const row=rows[i],c=row.candidates.find(x=>x.jobId===row.selectedJobId);
  assert.match(row.mood,/^[a-z_]+$/);
  assert.match(c.jobId,/^[a-f0-9-]{36}$/);
  const a=await readFile(join(src,'original',c.jobId+'.gif'));
  const b=await readFile(join(src,'256',report.variant+'-'+row.mood+'.webp'));
  assert.equal(hash(a),c.source.sha256);assert.equal(hash(b),c.outputs[256].sha256);
  const am=await sharp(a,{animated:true}).metadata(),bm=await sharp(b,{animated:true}).metadata();
  assert.equal(am.pages,bm.pages);assert.deepEqual(am.delay,bm.delay);
  const y=154+i*70;
  label(row.mood,26,y+20,14);
  const frames=[0,Math.floor(am.pages/2),am.pages-1];
  for(let k=0;k<3;k++){
   for(const [side,data] of [[0,a],[1,b]]){
    const frame=await sharp(data,{page:frames[k]}).resize(66,66,{fit:'contain',background:bg}).png().toBuffer();
    layers.push({input:frame,left:(side?655:170)+k*cell,top:y});
   }
  }
  if(light)checks.push({mood:row.mood,frames:am.pages,delay:am.delay,sourceSha256:c.source.sha256,webp256Sha256:c.outputs[256].sha256});
 }
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><g font-family="sans-serif">'+texts.join('')+'</g></svg>';
 layers.push({input:Buffer.from(svg),left:0,top:0});
 await sharp({create:{width:w,height:h,channels:3,background:bg}}).composite(layers).jpeg({quality:92}).toFile(join(dest,light?'light.jpg':'dark.jpg'));
}
await writeFile(join(dest,'review.json'),JSON.stringify({variant:report.variant,checks,status:'Contact sheets only. Human visual and playback approval required.'},null,2)+'\n',{flag:'wx'});
console.log('Prepared 2 actual frame comparison sheets for '+report.variant);
