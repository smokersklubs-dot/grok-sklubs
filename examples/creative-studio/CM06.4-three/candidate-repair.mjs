import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const filesDigest=files=>hash(JSON.stringify(Object.keys(files).sort().map(k=>[k,hash(files[k])])));
const paths=/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:mjs|js|ts|tsx|gd)$/;
export function stageCandidate(original,proposal,allowlist){
 if(!proposal||!Array.isArray(allowlist)||!Array.isArray(proposal.edits)||proposal.edits.length<1||proposal.edits.length>8)throw Error('Invalid patch');
 const next={...original},seen=new Set();for(const e of proposal.edits){if(!e||typeof e.path!=='string'||!paths.test(e.path)||!allowlist.includes(e.path)||seen.has(e.path)||!Object.hasOwn(original,e.path)||typeof original[e.path]!=='string'||typeof e.beforeSha256!=='string'||hash(original[e.path])!==e.beforeSha256||typeof e.content!=='string'||Buffer.byteLength(e.content)>200000)throw Error('Rejected patch');seen.add(e.path);next[e.path]=e.content;}
 const digest=filesDigest(next),baselineDigest=filesDigest(original);
 return {files:next,digest,baselineDigest,changed:[...seen],executed:false,applied:false};
}
export function reviewCandidate(staged,baseline,after,required){
 if(!staged||!Array.isArray(required)||!required.length||required.length>100||new Set(required).size!==required.length||baseline?.digest!==staged.baselineDigest||after?.digest!==staged.digest||filesDigest(staged.files)!==staged.digest)throw Error('Evidence mismatch');
 const parse=r=>{if(!Array.isArray(r?.checks)||r.checks.length!==required.length)throw Error('Missing checks');const m=new Map();for(const c of r.checks){if(!required.includes(c.id)||m.has(c.id)||!['pass','fail'].includes(c.status))throw Error('Invalid checks');m.set(c.id,c.status);}return m;};
 const a=parse(baseline),b=parse(after),fixed=required.filter(k=>a.get(k)==='fail'&&b.get(k)==='pass'),regressed=required.filter(k=>a.get(k)==='pass'&&b.get(k)==='fail');
 return {candidateAcceptedForReview:fixed.length>0&&regressed.length===0&&required.every(k=>b.get(k)==='pass'),fixed,regressed,independentlyVerified:false,applied:false};
}
