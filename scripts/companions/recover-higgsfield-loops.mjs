// Recover original completed Higgsfield jobs. No generation, no publishing, no credentials.
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sharp=createRequire(join(root,'server/package.json'))('sharp');
const dir=join(root,'scripts/companions/higgsfield-recovery');
const [variant,output,mode='--essential']=process.argv.slice(2);
assert.ok(variant&&output&&['--essential','--bonus'].includes(mode),'Usage: script <variant> <new directory outside checkout> [--essential|--bonus]');
const dest=resolve(output), rel=relative(root,dest);
assert.ok(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep));
const coverage=JSON.parse(await readFile(join(dir,'coverage-index.json'),'utf8'));
const records=new Map();
for(let i=1;i<=6;i++){
 const p=JSON.parse(await readFile(join(dir,'history-part-0'+i+'.json'),'utf8'));
 for(const r of p.records)records.set(r.jobId,r);
}
const mapping=coverage.byVariant[variant];
assert.ok(mapping,'Unknown variant');
const bonus=mode==='--bonus';
const moods=bonus?Object.keys(mapping).filter(m=>!coverage.keyMoods.includes(m)):coverage.keyMoods;
if(bonus) { assert.equal(variant,'coeur-menthe','Only the documented original bonus series is supported'); assert.equal(moods.length,18); }
else assert.equal(moods.length,16);
assert.ok(moods.every(m=>/^[a-z_]+$/.test(m)));
const hash=b=>createHash('sha256').update(b).digest('hex');
async function download(url,host){
 const u=new URL(url);
 assert.equal(u.protocol,'https:');assert.equal(u.hostname,host);
 const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 const limit=25*1024*1024;
 if(Number(r.headers.get('content-length'))>limit)throw Error('Oversize original');
 const reader=r.body.getReader(), chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit)throw Error('Oversize original');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks,total);
}
await mkdir(dest,{recursive:false});
for(const p of ['original','96','256','reference'])await mkdir(join(dest,p));
const report={variant,mode,source:'Higgsfield completed original jobs',items:[],references:[],limitations:'Technical checks only; artistic approval and runtime integration remain separate.'};
for(const [id,url] of Object.entries(coverage.sourcePortraitReferences[variant]??{})){
 try{
  assert.match(id,/^[a-f0-9-]{36}$/);
  const bytes=await download(url,'d2ol7oe51mr4n9.cloudfront.net');
  const m=await sharp(bytes).metadata();
  // Higgsfield's CDN can serve WebP bytes at a PNG-labelled URL. Trust decoded format, not suffix.
  assert.ok(['png','webp','jpeg'].includes(m.format),'Unsupported reference format: '+m.format);
  assert.ok((m.pages??1)===1&&m.width>0&&m.height>0&&m.width<=4096&&m.height<=4096);
  const filename=id+'.'+(m.format==='jpeg'?'jpg':m.format);
  await writeFile(join(dest,'reference',filename),bytes,{flag:'wx'});
  report.references.push({id,status:'recovered',filename,format:m.format,sha256:hash(bytes),width:m.width,height:m.height,alpha:m.hasAlpha});
 }catch(e){report.references.push({id,status:'failed',error:String(e.message)});}
}
for(const mood of moods){
 const ids=mapping[mood]??[];
 const row={mood,candidates:[],status:'missing'};report.items.push(row);
 for(const id of ids){
  const c={jobId:id};row.candidates.push(c);
  try{
   assert.match(id,/^[a-f0-9-]{36}$/);
   const r=records.get(id);assert.ok(r&&r.format==='gif');
   const b=await download(r.output,'d8j0ntlcm91z4.cloudfront.net');
   await writeFile(join(dest,'original',id+'.gif'),b,{flag:'wx'});
   const m=await sharp(b,{animated:true}).metadata();
   c.source={sha256:hash(b),width:m.width,height:m.pageHeight,frames:m.pages,delay:m.delay,alpha:m.hasAlpha};
   assert.equal(m.format,'gif');assert.ok(m.pages>=2&&m.pageHeight&&m.hasAlpha);
   assert.ok(m.delay?.length===m.pages&&m.delay.every(x=>x>0));
   assert.ok(m.width<=1024&&m.pageHeight<=1024&&m.pages<=128);
   const pixels=await sharp(b,{animated:true}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
   const frameSize=m.width*m.pageHeight*4;
   assert.equal(pixels.data.length,frameSize*m.pages);
   let transparent=false,visible=false;
   for(let j=3;j<pixels.data.length;j+=4){if(pixels.data[j]<255)transparent=true;if(pixels.data[j]>0)visible=true;}
   assert.ok(transparent&&visible,'No actual visible transparency');
   assert.ok(Array.from({length:m.pages-1},(_,i)=>!pixels.data.subarray(0,frameSize).equals(pixels.data.subarray((i+1)*frameSize,(i+2)*frameSize))).some(Boolean),'Static frames');
   const outputs={};
   for(const px of [96,256]){
    const converted=await sharp(b,{animated:true}).resize(px,px,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).webp({quality:90,alphaQuality:100,effort:4,loop:0,delay:m.delay}).toBuffer();
    const w=await sharp(converted,{animated:true}).metadata();
    assert.equal(w.width,px);assert.equal(w.pageHeight,px);assert.equal(w.pages,m.pages);assert.ok(w.hasAlpha);assert.deepEqual(w.delay,m.delay);assert.equal(w.loop,0);
    outputs[px]={sha256:hash(converted),bytes:converted.length,data:converted};
   }
   for(const px of [96,256]){
    await writeFile(join(dest,String(px),variant+'-'+mood+'.webp'),outputs[px].data,{flag:'wx'});
    delete outputs[px].data;
   }
   c.outputs=outputs;c.status='converted';row.status='converted';row.selectedJobId=id;break;
  }catch(e){c.status='failed';c.error=String(e.message);}
 }
}
const convertedCount=report.items.filter(x=>x.status==='converted').length;
report.summary=bonus?{bonusConverted:convertedCount,bonusExpected:moods.length,referencesRecovered:report.references.filter(x=>x.status==='recovered').length}:{essentialConverted:convertedCount,essentialExpected:moods.length,referencesRecovered:report.references.filter(x=>x.status==='recovered').length};
await writeFile(join(dest,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report.summary));
if(convertedCount!==moods.length||report.summary.referencesRecovered===0)process.exitCode=1;
