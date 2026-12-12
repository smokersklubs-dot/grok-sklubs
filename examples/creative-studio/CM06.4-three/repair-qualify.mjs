import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';import {proposeRepair,assessRepair} from './repair.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const fixed=await readFile(new URL('./godot3d.mjs',import.meta.url),'utf8');
const good='const collected=l.crystals.filter(c=>!remaining.includes(c.id)).map(c=>c.id);\n  const path=guideTarget(rows,player,collected);',bad='const path=guideTarget(rows,player,remaining);';
if(fixed.split(good).length!==2)throw Error('Known regression fixture anchor changed');
const original=fixed.replace(good,bad),candidate=proposeRepair({path:'godot3d.mjs',source:original,diagnostic:'Missing grid route'});
if(!candidate||candidate.candidate!==fixed)throw Error('Repair not exact');
const dir=await mkdtemp(join(tmpdir(),'cm064-repair-'));
const fixtures=['rules.mjs','world.mjs','godot3d.test.mjs','rules.test.mjs','world.test.mjs'];
const required=['godot3d.test.mjs','rules.test.mjs','world.test.mjs'];
try{
 for(const f of fixtures)await writeFile(join(dir,f),await readFile(new URL('./'+f,import.meta.url)),{flag:'wx'});
 async function qualify(source){
  await writeFile(join(dir,'godot3d.mjs'),source);
  const checks=required.map(id=>{const out=spawnSync(process.execPath,['--test',id],{cwd:dir,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024,env:{PATH:process.env.PATH??'',HOME:dir}});if(out.error||out.signal||out.status===null)throw Error('Test runner unavailable: '+id);const log=out.stdout+'\n'+out.stderr;return {id,status:out.status===0?'pass':'fail',exitCode:out.status,log:log.slice(-12000)};});
  return {sourceDigest:sha(source),checks};
 }
 const baseline=await qualify(original),after=await qualify(candidate.candidate),verdict=assessRepair(candidate,original,baseline,after,required);
 const report={version:1,fixture:'reintroduced-known-regression',baseline,after,verdict,liveApplication:false};
 await writeFile('repair-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify({fixture:report.fixture,baseline:baseline.checks.map(({id,status})=>({id,status})),candidate:after.checks.map(({id,status})=>({id,status})),verdict}));
 if(verdict.status!=='candidate-passes')process.exitCode=1;
}finally{await rm(dir,{recursive:true,force:true});}
