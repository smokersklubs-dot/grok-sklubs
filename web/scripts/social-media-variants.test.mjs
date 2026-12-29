import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveMedia, variantInput, copyMedia, addMedia, mediaForPayload } from '../src/components/social/mediaVariants.ts';
const a={id:'a',alt:'Original',name:'A',kind:'image',mime:'image/png',url:'/api/social/media/a',bytes:120,width:100,height:100};
const b={...a,id:'b',alt:'Alternative',name:'B',url:'/api/social/media/b'};
test('undefined override inherits the common media while [] explicitly removes all media for one account',()=>{
 assert.deepEqual(effectiveMedia([a],undefined),[a]);
 assert.deepEqual(effectiveMedia([a],{text:'variant'}),[a]);
 assert.deepEqual(effectiveMedia([a],{media:[]}),[]);
 assert.deepEqual(effectiveMedia([a],{media:[b]}),[b]);
});
test('wire representation preserves inheritance, explicit empty override, order, alt, and other variant fields',()=>{
 assert.deepEqual(variantInput({text:'variant'}),{text:'variant'});
 assert.deepEqual(variantInput({media:[],options:{theme:'dark'}}),{media:[],options:{theme:'dark'}});
 assert.deepEqual(variantInput({media:[b,a],title:'title'}),{media:[{id:'b',alt:'Alternative'},{id:'a',alt:'Original'}],title:'title'});
 assert.deepEqual(variantInput({media:undefined}),{});
});
test('customizing clones common media without modifying original or another account, and a duplicate import cannot duplicate a media ID',()=>{
 const custom=copyMedia([a]);custom[0].alt='Override';assert.equal(a.alt,'Original');
 assert.deepEqual(addMedia(custom,a),custom);assert.deepEqual(addMedia(custom,b).map(m=>m.id),['a','b']);
});
test('preview/check payload uses actual custom media and preserves metadata, including explicit empty',()=>{
 const inherited=mediaForPayload([a],undefined);assert.deepEqual(inherited,[{url:a.url,kind:a.kind,mime:a.mime,alt:a.alt,name:a.name,bytes:120,width:100,height:100,seconds:undefined}]);
 assert.deepEqual(mediaForPayload([a],{media:[]}),[]);
 assert.equal(mediaForPayload([a],{media:[b]})[0].url,b.url);
});
