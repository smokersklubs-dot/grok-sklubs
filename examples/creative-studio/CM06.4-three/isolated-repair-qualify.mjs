import {mkdtemp,readFile,writeFile,rm,copyFile} from 'node:fs/promises';import {join,resolve} from 'node:path';import {tmpdir} from 'node:os';import {createHash} from 'node:crypto';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import assert from 'node:assert/strict';
const dest=resolve(process.argv[2]??'isolated-repair-report.json'),dir=await mkdtemp(join(tmpdir(),'cm064-repair-fixture-'));
const files=['rules.mjs','world.mjs','simulation.mjs','godot3d.mjs','combat.mjs','cinematic.mjs','project-bridge.mjs','studio-save.mjs','rules.test.mjs','world.test.mjs','simulation.test.mjs','godot3d.test.mjs','combat.test.mjs','cinematic.test.mjs','project-bridge.test.mjs','studio-save.test.mjs','candidate-repair.mjs','isolated-repair.mjs'];
try{
 for(const f of files)await copyFile(new URL('./'+f,import.meta.url),join(dir,f));
 const path=join(dir,'godot3d.mjs'),good=await readFile(path,'utf8'),anchor='const collected=l.crystals.filter(c=>!remaining.includes(c.id)).map(c=>c.id);\n  const path=guideTarget(rows,player,collected);';
 assert.equal(good.split(anchor).length,2);
 const bad=good.replace(anchor,'const path=guideTarget(rows,player,remaining);');
 await writeFile(path,bad);
 const proposal={edits:[{path:'godot3d.mjs',beforeSha256:createHash('sha256').update(bad).digest('hex'),content:good}]};
 await writeFile(join(dir,'candidate.json'),JSON.stringify(proposal));
 const result=await promisify(execFile)(process.execPath,[join(dir,'isolated-repair.mjs'),join(dir,'candidate.json'),dest],{timeout:600000,maxBuffer:1000000});
 const report=JSON.parse(await readFile(dest,'utf8'));assert.equal(report.verdict.candidateAcceptedForReview,true);assert.ok(report.verdict.fixed.includes('godot3d.test.mjs'));assert.deepEqual(report.verdict.regressed,[]);assert.equal(report.liveApplication,false);assert.equal(await readFile(path,'utf8'),bad);console.log(result.stdout);
}finally{await rm(dir,{recursive:true,force:true});}
