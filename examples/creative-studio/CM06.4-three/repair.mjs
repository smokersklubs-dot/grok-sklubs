import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
const fixes=Object.freeze({
 'grid-inventory-contract':Object.freeze({path:'godot3d.mjs',before:'const path=guideTarget(rows,player,remaining);',after:'const collected=l.crystals.filter(c=>!remaining.includes(c.id)).map(c=>c.id);\n  const path=guideTarget(rows,player,collected);',diagnostic:'Missing grid route'})
});
export function proposeRepair({path,source,diagnostic}){
 if(typeof source!=='string'||Buffer.byteLength(source)>200000||typeof diagnostic!=='string'||diagnostic.length>2000)throw Error('Invalid repair request');
 for(const [id,f] of Object.entries(fixes)){
  if(path!==f.path||!diagnostic.includes(f.diagnostic))continue;
  if(source.split(f.before).length!==2||source.includes(f.after))continue;
  const candidate=source.replace(f.before,f.after);
  return {version:1,id,path,beforeDigest:digest(source),afterDigest:digest(candidate),candidate};
 }
 return null;
}
export function assessRepair(proposal,original,baseline,candidate,required){
 if(!proposal||typeof original!=='string'||!Array.isArray(required)||required.length<1||required.length>100||new Set(required).size!==required.length)throw Error('Invalid repair review');
 const f=fixes[proposal.id];
 if(!f||proposal.path!==f.path||original.split(f.before).length!==2||proposal.beforeDigest!==digest(original)||proposal.candidate!==original.replace(f.before,f.after)||proposal.afterDigest!==digest(proposal.candidate))throw Error('Repair changed');
 function checks(report,sourceDigest){
  if(!report||report.sourceDigest!==sourceDigest||!Array.isArray(report.checks)||report.checks.length!==required.length)throw Error('Evidence mismatch');
  const m=new Map();for(const c of report.checks){if(!required.includes(c.id)||m.has(c.id)||!['pass','fail'].includes(c.status))throw Error('Invalid check evidence');m.set(c.id,c.status);}return m;
 }
 const a=checks(baseline,proposal.beforeDigest),b=checks(candidate,proposal.afterDigest);
 const fixed=required.filter(k=>a.get(k)==='fail'&&b.get(k)==='pass'),regressed=required.filter(k=>a.get(k)==='pass'&&b.get(k)==='fail');
 return {status:fixed.length>0&&regressed.length===0&&required.every(k=>b.get(k)==='pass')?'candidate-passes':'rejected',fixed,regressed,independentlyVerified:false,sourceApplied:false};
}
