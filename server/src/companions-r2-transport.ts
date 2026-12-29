/** Read-only companion archive transport. No SDK dependency, no redirects, no public URLs,
 * no REST credential fallback when S3 is requested. SigV4: AWS S3 header authentication. */
import { createHash, createHmac } from 'node:crypto';

export type R2S3Credentials = { accessKeyId: string; secretAccessKey: string };
export type R2ReadScope = { account:string; bucket:string; token:string; s3?: R2S3Credentials; disabled?:boolean };
const ACCOUNT=/^[a-f0-9]{32}$/;
const BUCKET=/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const CANONICAL_ARCHIVE=/^originals\/fin03\/sha256\/[a-f0-9]{64}\/\d+-fin03-original-[a-z0-9-]+\.zip$/;
const PROVEN_FLAT_ARCHIVE=/^originals\/fin03\/\d+-fin03-original-[a-z0-9-]+\.zip$/;
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const hmac=(key:string|Buffer,value:string)=>createHmac('sha256',key).update(value).digest();
const EMPTY_SHA256=hash('');
const validS3=(s:R2ReadScope)=>!!s.s3&&ACCOUNT.test(s.account)&&BUCKET.test(s.bucket)&&/^[a-zA-Z0-9]{16,128}$/.test(s.s3.accessKeyId)&&/^[a-fA-F0-9]{64}$/.test(s.s3.secretAccessKey);
export const r2ReadsEnabled=(scope:R2ReadScope):boolean=>!scope.disabled&&(scope.s3!==undefined?validS3(scope):!!(scope.account&&scope.token));

/** Explicit selection, or any populated dedicated S3 field, disables REST fallback. */
export function companionReadScope(env:NodeJS.ProcessEnv, legacy:R2ReadScope):R2ReadScope {
 const mode=env.COMPANIONS_R2_TRANSPORT?.trim().toLowerCase();
 const names=['COMPANIONS_R2_S3_ACCOUNT_ID','COMPANIONS_R2_S3_BUCKET','COMPANIONS_R2_S3_ACCESS_KEY_ID','COMPANIONS_R2_S3_SECRET_ACCESS_KEY'];
 if(mode==='s3'||names.some(n=>!!env[n])){
  const scope={account:env[names[0]]?.trim()??'',bucket:env[names[1]]?.trim()??'',token:'',s3:{accessKeyId:env[names[2]]?.trim()??'',secretAccessKey:env[names[3]]?.trim()??''}};
  return {...scope,disabled:!!(mode&&mode!=='s3')||!validS3(scope)};
 }
 return !mode||mode==='rest'?legacy:{account:'',bucket:'',token:'',disabled:true};
}

/** Pure header signer, only GET, empty body, region `auto` in production. */
export function signArchiveGet(host:string,uri:string,range:string,credentials:R2S3Credentials,date:Date,region='auto') {
 const iso=date.toISOString().replace(/[:-]|\.\d{3}/g,'');const day=iso.slice(0,8);
 const signed='host;range;x-amz-content-sha256;x-amz-date';
 const canonical=['GET',uri,'',`host:${host}\nrange:${range}\nx-amz-content-sha256:${EMPTY_SHA256}\nx-amz-date:${iso}\n`,signed,EMPTY_SHA256].join('\n');
 const credentialScope=`${day}/${region}/s3/aws4_request`;
 const toSign=['AWS4-HMAC-SHA256',iso,credentialScope,hash(canonical)].join('\n');
 const key=hmac(hmac(hmac(hmac('AWS4'+credentials.secretAccessKey,day),region),'s3'),'aws4_request');
 return {Range:range,'x-amz-date':iso,'x-amz-content-sha256':EMPTY_SHA256,Authorization:`AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${credentialScope},SignedHeaders=${signed},Signature=${hmac(key,toSign).toString('hex')}`};
}

/** Only exact bounded single ranges. S3 key grammar excludes URL ambiguity/dot segments.
 * Callers choose a canonical catalogue key or a flat key already bound to operator proof. */
export async function fetchArchiveRange(scope:R2ReadScope,key:string,range:string,fetchImpl:typeof fetch,timeoutMs:number,verifiedFlat=false):Promise<Response|null>{
 if(!r2ReadsEnabled(scope))return null;
 const span=/^bytes=(\d+)-(\d+)$/.exec(range),suffix=/^bytes=-(\d+)$/.exec(range);
 const start=span?Number(span[1]):0,end=span?Number(span[2]):Number(suffix?.[1])-1;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end-start+1>32*1024*1024)return null;
 try {
  const req={method:'GET',signal:AbortSignal.timeout(timeoutMs),redirect:'error' as const};
  if(scope.s3){
   if(!(verifiedFlat?PROVEN_FLAT_ARCHIVE:CANONICAL_ARCHIVE).test(key))return null;
   const host=`${scope.account}.r2.cloudflarestorage.com`,uri=`/${scope.bucket}/${key}`;
   return await fetchImpl(`https://${host}${uri}`,{...req,headers:signArchiveGet(host,uri,range,scope.s3,new Date())});
  }
  return await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${scope.account}/r2/buckets/${scope.bucket}/objects/${key}`,{...req,headers:{Authorization:`Bearer ${scope.token}`,Range:range}});
 }catch{return null;}
}

/** Cap stream bytes before buffering, including responses without Content-Length. */
export async function boundedArchiveBody(res:Response,max:number,expected?:number):Promise<Buffer|null>{
 const declared=res.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>max||(expected!==undefined&&Number(declared)!==expected))){await res.body?.cancel();return null;}
 const reader=res.body?.getReader();if(!reader)return null;
 const chunks:Buffer[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();return null;}chunks.push(Buffer.from(value));}return total>0&&(expected===undefined||total===expected)?Buffer.concat(chunks,total):null;}catch{return null;}finally{reader.releaseLock();}
}
