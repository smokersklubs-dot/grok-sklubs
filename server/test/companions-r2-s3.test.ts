import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companionReadScope,fetchArchiveRange,r2ReadsEnabled,signArchiveGet} from '../src/companions-r2-transport.js';
import {r2RangeFetcher} from '../src/companions-r2.js';
const legacy={account:'legacy',bucket:'legacy',token:'legacy-secret'};
const env={COMPANIONS_R2_TRANSPORT:'s3',COMPANIONS_R2_S3_ACCOUNT_ID:'a'.repeat(32),COMPANIONS_R2_S3_BUCKET:'ollobu-assets',COMPANIONS_R2_S3_ACCESS_KEY_ID:'b'.repeat(32),COMPANIONS_R2_S3_SECRET_ACCESS_KEY:'c'.repeat(64)};
const scope=companionReadScope(env,legacy);
const key=`originals/fin03/sha256/${'d'.repeat(64)}/1-fin03-original-fixture.zip`;

test('AWS official SigV4 GET Object example (header authentication, 2013-05-24)',()=>{
 const signed=signArchiveGet('examplebucket.s3.amazonaws.com','/test.txt','bytes=0-9',{accessKeyId:'AKIAIOSFODNN7EXAMPLE',secretAccessKey:'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'},new Date('2013-05-24T00:00:00Z'),'us-east-1');
 assert.equal(signed.Authorization,'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});
test('S3 selection is explicit; incomplete, invalid or conflicting settings never use legacy account',async()=>{
 assert.equal(companionReadScope({},legacy),legacy);
 assert.equal(r2ReadsEnabled(scope),true);assert.equal(scope.token,'');
 const bad=[{COMPANIONS_R2_TRANSPORT:'s3'},{...env,COMPANIONS_R2_S3_SECRET_ACCESS_KEY:''},{...env,COMPANIONS_R2_S3_ACCOUNT_ID:'bad/path'},{...env,COMPANIONS_R2_TRANSPORT:'rest'},{COMPANIONS_R2_S3_BUCKET:'ollobu-assets'},{COMPANIONS_R2_TRANSPORT:'typo'}];
 let calls=0;const mock=(async()=>{calls++;return new Response(null,{status:404})}) as typeof fetch;
 for(const row of bad){const s=companionReadScope(row,legacy);assert.equal(r2ReadsEnabled(s),false);assert.equal(await fetchArchiveRange(s,key,'bytes=0-9',mock,100),null);}
 assert.equal(calls,0);
});
test('S3 GET fixed bucket/path, signed exact range, no secret or redirects; 403 never falls back',async()=>{
 let calls=0;
 const mock=(async(url,init)=>{calls++;assert.equal(url,`https://${scope.account}.r2.cloudflarestorage.com/${scope.bucket}/${key}`);assert.equal(init?.method,'GET');assert.equal(init?.redirect,'error');const h=new Headers(init?.headers);assert.equal(h.get('range'),'bytes=2-4');assert.match(h.get('authorization')!,/AWS4-HMAC-SHA256 Credential=b{32}\/\d{8}\/auto\/s3\/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=[a-f0-9]{64}/);assert.ok(!JSON.stringify([url,init?.headers]).includes(scope.s3!.secretAccessKey));assert.ok(!JSON.stringify([url,init?.headers]).includes(legacy.token));return calls===1?new Response('234',{status:206,headers:{'content-range':'bytes 2-4/10'}}):new Response('denied',{status:403});}) as typeof fetch;
 const read=r2RangeFetcher(scope,mock);assert.equal((await read(key,'bytes=2-4'))?.bytes.toString(),'234');assert.equal(await read(key,'bytes=2-4'),null);
 for(const bad of ['../foo','https://outside.test','originals/fin03/../a.zip','originals/fin03/1-fin03-original-fixture.zip',key+'?token=bad'])assert.equal(await read(bad,'bytes=2-4'),null);
 assert.equal(await read(key,'bytes=0-999999999'),null);assert.equal(calls,2);
});
test('S3 rejects redirect statuses, ignored ranges, mismatched ranges, oversize streams and incorrect declared lengths',async()=>{
 const factories=[()=>new Response(null,{status:302,headers:{location:'https://outside.example'}}),()=>new Response('0123456789',{status:200}),()=>new Response('123',{status:206,headers:{'content-range':'bytes 1-3/10'}}),()=>new Response('2345',{status:206,headers:{'content-range':'bytes 2-4/10'}}),()=>new Response('234',{status:206,headers:{'content-range':'bytes 2-4/10','content-length':'100000000'}}),()=>new Response('234',{status:206,headers:{'content-range':'bytes 2-4/4'}})];
 for(const make of factories)assert.equal(await r2RangeFetcher(scope,(async()=>make()) as typeof fetch)(key,'bytes=2-4'),null);
});
