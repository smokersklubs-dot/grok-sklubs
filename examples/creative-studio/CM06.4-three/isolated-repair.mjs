// Operator-only bounded worker for model-supplied JSON candidates. Never exposed as an unrestricted chat shell.
import {readFile,mkdtemp,writeFile,mkdir,chmod,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';import {tmpdir} from 'node:os';import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';import {stageCandidate,reviewCandidate} from './candidate-repair.mjs';
const image=process.env.CM064_REPAIR_IMAGE_ID;
if(!/^sha256:[a-f0-9]{64}$/.test(image??''))throw Error('Provide explicitly reviewed locally installed Node 22 Docker image ID');
if(process.argv.length!==4)throw Error('Usage: node isolated-repair.mjs candidate.json new-report.json');
const proposalPath=resolve(process.argv[2]),output=resolve(process.argv[3]);
if((await stat(proposalPath)).size>1700000)throw Error('Proposal limit');
const proposal=JSON.parse(await readFile(proposalPath,'utf8'));
const allowlist=['rules.mjs','world.mjs','simulation.mjs','godot3d.mjs','combat.mjs','cinematic.mjs','project-bridge.mjs','studio-save.mjs'];
const required=['rules.test.mjs','world.test.mjs','simulation.test.mjs','godot3d.test.mjs','combat.test.mjs','cinematic.test.mjs','project-bridge.test.mjs','studio-save.test.mjs'];
const original={};for(const f of allowlist)original[f]=await readFile(new URL('./'+f,import.meta.url),'utf8');
const candidate=stageCandidate(original,proposal,allowlist);
const fixture=Object.fromEntries(await Promise.all(required.map(async f=>[f,await readFile(new URL('./'+f,import.meta.url),'utf8')])));
const fixtureDigest=createHash('sha256').update(JSON.stringify(required.map(f=>[f,fixture[f]]))).digest('hex');
const root=await mkdtemp(join(tmpdir(),'cm064-isolated-'));
try{
 async function qualify(label,files,digest){
  const dir=join(root,label);await mkdir(dir);await chmod(dir,0o755);
  for(const [f,s] of Object.entries({...files,...fixture}))await writeFile(join(dir,f),s,{flag:'wx',mode:0o444});
  const checks=[];for(const id of required){
   const name='cm064-repair-'+randomUUID();
   let out;try{out=spawnSync('docker',['run','--rm','--name',name,'--pull=never','--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=64','--memory=256m','--memory-swap=256m','--cpus=1','--user=65534:65534','--tmpfs','/tmp:rw,noexec,nosuid,size=32m','--mount','type=bind,src='+dir+',dst=/work,readonly','--workdir','/work','--entrypoint','node',image,'--test',id],{timeout:30000,maxBuffer:1000000,encoding:'utf8'});}
   finally{spawnSync('docker',['rm','-f',name],{timeout:10000,stdio:'ignore'});}
   if(out.error||out.signal||out.status===null||[125,126,127].includes(out.status))throw Error('Sandbox execution unavailable: '+id);
   checks.push({id,status:out.status===0?'pass':'fail',exitCode:out.status,log:(out.stdout+'\n'+out.stderr).slice(-6000)});
  }return {digest,checks};
 }
 const before=await qualify('before',original,candidate.baselineDigest),after=await qualify('after',candidate.files,candidate.digest),verdict=reviewCandidate(candidate,before,after,required);
 await writeFile(output,JSON.stringify({version:1,image,fixtureDigest,before,after,verdict,liveApplication:false},null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({verdict,report:output}));
 if(!verdict.candidateAcceptedForReview)process.exitCode=1;
}finally{await rm(root,{recursive:true,force:true});}
