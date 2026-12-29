import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
const dir=mkdtempSync(join(tmpdir(),'ollobu-graphic-media-'));process.env.DATA_DIR=dir;process.env.DB_PATH=join(dir,'test.db');process.env.SESSION_SECRET='fixture-graphic-media-test-secret';process.env.NO_SCHEDULER='1';process.env.SHELL_ENABLED='0';process.env.EMAIL_VERIFICATION='0';delete process.env.SOCIAL_REMOTE_NETWORKS;
const {api}=await import('../src/routes.js');const {users,bots}=await import('../src/store.js');const {createSession,SESSION_COOKIE}=await import('../src/auth.js');const {readLibraryFile}=await import('../src/computer.js');const {social}=await import('../src/social-service.js');const {createDesign,getDesign,saveDesign}=await import('../src/graphicdocs.js');const {createDoc,serializeDoc}=await import('../src/clientshared/graphicdoc.js');const {sha256Of}=await import('../src/design-media-snapshot.js');
test('a browser graphic PNG is accepted only against exact owned saved input and output checksums and valid dimensions',async()=>{
 const a=users.create('graphic-media-a@example.invalid','A','unused'),b=users.create('graphic-media-b@example.invalid','B','unused');const bot=bots.create(a.id,{name:'Studio A'}),foreign=bots.create(b.id,{name:'Studio B'});
 const ta=createSession(a.id).token,tb=createSession(b.id).token;
 const call=(path:string,body:unknown,token=ta,owner?:string,locale="en")=>api.request(path,{method:'POST',headers:{cookie:`${SESSION_COOKIE}=${token}`,'content-type':'application/json','x-sklubot-locale':locale,...(owner?{'X-Sklubot-Account':owner}:{})},body:JSON.stringify(body)});
 const doc=createDoc(320,240,'#ff5533'),d=createDesign(a.id,{title:'Original graphic',doc});const inputSha256=sha256Of(serializeDoc(d.doc));
 const makePng=(w:number,h:number)=>sharp({create:{width:w,height:h,channels:3,background:'#ff5533'}}).png().toBuffer();const bytes=await makePng(320,240);const outputSha256=sha256Of(bytes),png='data:image/png;base64,'+bytes.toString('base64');
 const route=`/designs/${d.id}/media-snapshot`,data={expected:d.version,page:0,botId:bot.id,destination:'video',inputSha256,outputSha256,png};
 assert.equal((await call(route,{...data,botId:foreign.id},tb)).status,404);assert.equal((await call(route,{...data,botId:foreign.id})).status,404);assert.equal((await call(route,data,ta,b.id)).status,409);
 assert.equal((await call(route,{...data,inputSha256:'0'.repeat(64)})).status,409);assert.equal((await call(route,{...data,expected:2})).status,409);assert.equal((await call(route,{...data,page:4})).status,400);
 for(const [locale,error] of [["fr","L’empreinte de vérification du PNG est invalide."],["en","PNG checksum is invalid"]]){
  const refusal=await call(route,{...data,outputSha256:'0'.repeat(64)},ta,undefined,locale);assert.equal(refusal.status,400);assert.equal((await refusal.json() as {error:string}).error,error);
 }
 const oversized=await api.request(route,{method:'POST',headers:{cookie:`${SESSION_COOKIE}=${ta}`,'content-type':'application/json','content-length':'33554432'},body:'{}'});assert.equal(oversized.status,413);const bad=await makePng(319,240);assert.equal((await call(route,{...data,png:'data:image/png;base64,'+bad.toString('base64'),outputSha256:sha256Of(bad)})).status,400);
 const truncated=bytes.subarray(0,40);assert.equal((await call(route,{...data,png:'data:image/png;base64,'+truncated.toString('base64'),outputSha256:sha256Of(truncated)})).status,400);
 const good=await call(route,data);assert.equal(good.status,200,await good.clone().text());const result=await good.json();assert.equal(result.media.sha256,outputSha256);assert.deepEqual(readLibraryFile(bot.id,result.media.path),bytes);
 assert.deepEqual(result.receipt,{designId:d.id,version:1,page:0,inputSha256,outputSha256,width:320,height:240,renderSource:'browser-graphic-canvas'});
 const manifest=JSON.parse(readLibraryFile(bot.id,`designs/receipt-${d.id}-v1-p1-${outputSha256}-video.json`).toString('utf8'));assert.equal(manifest.path,result.media.path);assert.equal(manifest.inputSha256,inputSha256);
 assert.deepEqual(await (await call(route,data)).json(),result);
 const soc=await call(route,{...data,destination:'social'});assert.equal(soc.status,200,await soc.clone().text());const receipt=await soc.json();const privateMedia=await api.request(receipt.media.url.replace(/^\/api/,''),{headers:{cookie:`${SESSION_COOKIE}=${ta}`}});assert.deepEqual(Buffer.from(await privateMedia.arrayBuffer()),bytes);assert.equal(social.posts.list(a.id).length,0);
 const old=getDesign(a.id,d.id);assert.equal(old.version,1);assert.deepEqual(old.doc,doc);saveDesign(a.id,d.id,{doc,baseVersion:1,title:'New revision'});assert.equal((await call(route,data)).status,409);
});
