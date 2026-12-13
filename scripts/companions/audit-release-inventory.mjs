// P0 release inventory. Read-only audit of actual assets; does not promote or synthesize art.
import { createRequire } from 'node:module';
import { readFile,writeFile } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANION_SHAPES,COMPANION_COLORS,COMPANION_IDS } from '../../server/src/companions.ts';
import { KEY_MOODS,ANIMATED_COMPANIONS } from '../../server/src/clientshared/companionAnimation.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sharp=createRequire(join(root,'server/package.json'))('sharp');
const assets=join(root,'web/public/companions');
const ids=COMPANION_SHAPES.flatMap(s=>COMPANION_COLORS.map(c=>s+'-'+c));
const declared=new Set(COMPANION_IDS);
const sizes=[96,256];
if(ids.length!==288||new Set(ids).size!==288||KEY_MOODS.length!==16||new Set(KEY_MOODS).size!==16)throw Error('P0 target matrix changed');
async function inspect(id,px,mood){
 const path=mood?join(assets,'anim',String(px),id+'-'+mood+'.webp'):join(assets,String(px),id+'.webp');
 let b;
 try{b=await readFile(path);}catch(e){if(e.code==='ENOENT')return 'missing';throw e;}
 try{
  const m=await sharp(b,{animated:true}).metadata();
  if(m.format!=='webp'||m.width!==px||(m.pageHeight??m.height)!==px||!m.hasAlpha)return 'invalid-format';
  if(mood){
   if((m.pages??1)<2)return 'not-animated';
   if(!Array.isArray(m.delay)||m.delay.length!==m.pages||!m.delay.every(x=>Number.isFinite(x)&&x>0))return 'invalid-timing';
  } else if((m.pages??1)!==1)return 'unexpected-animation';
  return 'present';
 }catch{return 'decode-error';}
}
const staticRows=[],loopRows=[],bonusRows=[];
for(const id of ids){
 const files={};for(const px of sizes)files[px]=await inspect(id,px);
 staticRows.push({id,declared:declared.has(id),files,complete:sizes.every(px=>files[px]==='present')});
 for(const mood of KEY_MOODS){
  const files={};for(const px of sizes)files[px]=await inspect(id,px,mood);
  loopRows.push({id,mood,declared:ANIMATED_COMPANIONS[id]?.includes(mood)??false,files,complete:sizes.every(px=>files[px]==='present')});
 }
 for(const mood of ANIMATED_COMPANIONS[id]??[]){
  if(KEY_MOODS.includes(mood))continue;
  const files={};for(const px of sizes)files[px]=await inspect(id,px,mood);
  bonusRows.push({id,mood,files,complete:sizes.every(px=>files[px]==='present')});
 }
}
const count=(rows,pred)=>rows.filter(pred).length;
const summary={targetVariants:288,declaredVariants:declared.size,staticPairs:count(staticRows,x=>x.complete),targetStaticFiles:576,staticFiles:staticRows.reduce((n,x)=>n+count(sizes,p=>x.files[p]==='present'),0),declaredEssentialLoops:count(loopRows,x=>x.declared),targetEssentialLoops:4608,essentialPairs:count(loopRows,x=>x.complete),declaredAndCompleteEssentialPairs:count(loopRows,x=>x.complete&&x.declared),essentialFiles:loopRows.reduce((n,x)=>n+count(sizes,p=>x.files[p]==='present'),0),bonusPairs:count(bonusRows,x=>x.complete),declaredMissingStatic:count(staticRows,x=>x.declared&&!x.complete),declaredMissingLoops:count(loopRows,x=>x.declared&&!x.complete),undeclaredStatic:count(staticRows,x=>!x.declared&&x.complete),undeclaredEssentialLoops:count(loopRows,x=>!x.declared&&x.complete)};
const report={summary,staticRows,loopRows,bonusRows,limitations:['Metadata checks only; not visual approval, frame-content comparison, playback or device certification.','Both 96 and 256px expected for each pair.']};
console.log(JSON.stringify(summary,null,2));
const output=process.argv.find(x=>x.startsWith('--report='));
if(output)await writeFile(resolve(output.slice(9)),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
if(process.argv.includes('--release')&&(summary.declaredVariants!==288||summary.staticPairs!==288||summary.declaredAndCompleteEssentialPairs!==4608||summary.declaredMissingLoops!==0||bonusRows.some(x=>!x.complete)))process.exitCode=1;
