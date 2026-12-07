import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
 SHAPES,COLORS,PALETTES,DEFAULT_SELECTION,VARIANTS,ATLASES,
 validateSelection,getPlushSprite,
} from '../src/components/plush/catalog.mjs';
import {
 selectionKey,readPlushSelection,writePlushSelection,clearPlushSelection,
} from '../src/components/plush/selection-storage.mjs';
import {profileKey} from '../src/components/companion3d/profile-storage.mjs';

function memoryStorage(){
 const values=new Map();
 return {
  values,
  getItem:key=>values.get(key)??null,
  setItem:(key,value)=>values.set(key,String(value)),
  removeItem:key=>values.delete(key),
 };
}
const first=()=>({shapeId:SHAPES[0].id,colorId:COLORS[0].id});
const last=()=>({shapeId:SHAPES.at(-1).id,colorId:COLORS.at(-1).id});
const identity=value=>`${value.shapeId}:${value.colorId}`;

test('catalogue contains the full Cartesian product of 18 shapes and 12 colours',()=>{
 assert.deepEqual(SHAPES.map(shape=>shape.id),Array.from({length:18},(_,i)=>String(i+1).padStart(2,'0')));
 assert.equal(COLORS.length,12);
 assert.equal(new Set(COLORS.map(color=>color.id)).size,12);
 assert.equal(PALETTES.length,3);
 assert.deepEqual(new Set(COLORS.map(color=>color.family)),new Set(['pastels','vivid','contrast']));
 for(const shape of SHAPES)assert.ok(typeof shape.labelKey==='string'&&shape.labelKey.length>0);
 for(const color of COLORS){
  assert.ok(typeof color.labelKey==='string'&&color.labelKey.length>0);
  assert.match(color.hex,/^#[a-f\d]{6}$/i);
 }
 const expected=new Set(SHAPES.flatMap(shape=>COLORS.map(color=>`${shape.id}:${color.id}`)));
 assert.equal(VARIANTS.length,216);
 assert.deepEqual(new Set(VARIANTS.map(identity)),expected);
 assert.deepEqual(validateSelection(DEFAULT_SELECTION),DEFAULT_SELECTION);
});

test('all 216 portraits route to nine real PNG sheets and stay within their bounds',()=>{
 const expectedSheets=new Set(['01-06','07-12','13-18'].flatMap(group=>
  ['pastels','vivid','contrast'].map(palette=>`${group}-${palette}`)));
 assert.deepEqual(new Set(Object.keys(ATLASES)),expectedSheets);
 const pngDimensions=new Map();
 const rectangles=new Set();
 const counts=new Map();
 const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
 for(const variant of VARIANTS){
  const sprite=getPlushSprite(variant);
  const groupStart=Math.floor((Number(variant.shapeId)-1)/6)*6+1;
  const group=`${String(groupStart).padStart(2,'0')}-${String(groupStart+5).padStart(2,'0')}`;
  const family=COLORS.find(color=>color.id===variant.colorId).family;
  assert.equal(sprite.sheetId,`${group}-${family}`,identity(variant));
  assert.equal(sprite.src,`/companions/plush/${sprite.sheetId}.png`);
  if(!pngDimensions.has(sprite.src)){
   const path=fileURLToPath(new URL(`../public${sprite.src}`,import.meta.url));
   const bytes=readFileSync(path);
   assert.deepEqual(bytes.subarray(0,8),pngSignature,`${path} must be a PNG`);
   assert.equal(bytes.toString('ascii',12,16),'IHDR');
   pngDimensions.set(sprite.src,[bytes.readUInt32BE(16),bytes.readUInt32BE(20)]);
  }
  const [imageWidth,imageHeight]=pngDimensions.get(sprite.src);
  assert.equal(typeof sprite.viewBox,'string');
  const bounds=sprite.viewBox.trim().split(/[\s,]+/).map(Number);
  assert.equal(bounds.length,4,identity(variant));
  assert.ok(bounds.every(Number.isFinite),identity(variant));
  const [x,y,width,height]=bounds;
  assert.ok(x>=0&&y>=0&&width>0&&height>0,`${identity(variant)} has invalid bounds`);
  assert.ok(x+width<=imageWidth&&y+height<=imageHeight,`${identity(variant)} leaves its PNG`);
  const rectangle=`${sprite.sheetId}:${bounds.join(',')}`;
  assert.ok(!rectangles.has(rectangle),`${identity(variant)} reuses another portrait`);
  rectangles.add(rectangle);
  counts.set(sprite.sheetId,(counts.get(sprite.sheetId)??0)+1);
 }
 assert.equal(pngDimensions.size,9);
 assert.equal(rectangles.size,216);
 assert.deepEqual(new Set(counts.keys()),expectedSheets);
 for(const count of counts.values())assert.equal(count,24);
});

test('selection validation returns a defensive copy and rejects unknown data',()=>{
 const input=first();
 const result=validateSelection(input);
 assert.deepEqual(result,input);
 assert.notEqual(result,input);
 input.shapeId='unknown';
 assert.equal(result.shapeId,SHAPES[0].id);
 const invalid=[
  null,undefined,0,'01',[],{},
  {shapeId:first().shapeId},{colorId:first().colorId},
  {...first(),shapeId:'00'},{...first(),shapeId:'19'},
  {...first(),shapeId:'../../profile'},{...first(),shapeId:1},
  {...first(),colorId:'unknown'},{...first(),colorId:'__proto__'},
  {...first(),colorId:null},{...first(),extra:true},
  {...first(),schemaVersion:1},
 ];
 for(const value of invalid){
  assert.throws(()=>validateSelection(value),`validateSelection accepted ${JSON.stringify(value)}`);
  assert.throws(()=>getPlushSprite(value),`getPlushSprite accepted ${JSON.stringify(value)}`);
 }
});

test('selection keys preserve account and bot boundaries without delimiter collisions',()=>{
 assert.equal(selectionKey('account','bot'),'sklubot.plush.selection.v1:'+JSON.stringify(['account','bot']));
 assert.notEqual(selectionKey('a:b','c'),selectionKey('a','b:c'));
 assert.notEqual(selectionKey('a","b','c'),selectionKey('a','b","c'));
 for(const invalid of ['', ' ', '\n',null,undefined,42]){
  assert.throws(()=>selectionKey(invalid,'bot'));
  assert.throws(()=>selectionKey('account',invalid));
 }
});

test('saved selections roundtrip with schema version 1 and cannot mutate through their input',()=>{
 const storage=memoryStorage();
 assert.equal(readPlushSelection(storage,'account','bot'),null);
 const input=first();
 const saved=writePlushSelection(storage,'account','bot',input);
 assert.deepEqual(saved,first());
 assert.notEqual(saved,input);
 assert.ok(Object.isFrozen(saved));
 const raw=JSON.parse(storage.getItem(selectionKey('account','bot')));
 assert.deepEqual(raw,{schemaVersion:1,...first()});
 input.shapeId='unknown';
 assert.deepEqual(readPlushSelection(storage,'account','bot'),first());
});

test('selection changes and clearing are isolated by account and bot, including existing 3D profiles',()=>{
 const storage=memoryStorage();
 const existingProfile='{"schemaVersion":2,"shape":"nova","color":"#eeeeee"}';
 storage.setItem(profileKey('account-a','bot-1'),existingProfile);
 writePlushSelection(storage,'account-a','bot-1',first());
 writePlushSelection(storage,'account-a','bot-2',last());
 writePlushSelection(storage,'account-b','bot-1',last());
 assert.equal(readPlushSelection(storage,'account-b','bot-2'),null);
 clearPlushSelection(storage,'account-a','bot-1');
 assert.equal(readPlushSelection(storage,'account-a','bot-1'),null);
 assert.deepEqual(readPlushSelection(storage,'account-a','bot-2'),last());
 assert.deepEqual(readPlushSelection(storage,'account-b','bot-1'),last());
 assert.equal(storage.getItem(profileKey('account-a','bot-1')),existingProfile);
});

test('invalid writes leave valid choices, other bots and the 3D profile untouched',()=>{
 const storage=memoryStorage();
 storage.setItem(profileKey('account','bot'),'existing-3D-profile');
 writePlushSelection(storage,'account','bot',first());
 writePlushSelection(storage,'other-account','bot',last());
 const before=[...storage.values.entries()];
 for(const value of [null,{},'{}',{...first(),shapeId:'unknown'},{...first(),colorId:'unknown'},{...first(),extra:true}]){
  assert.throws(()=>writePlushSelection(storage,'account','bot',value));
  assert.deepEqual([...storage.values.entries()],before);
 }
 assert.deepEqual(readPlushSelection(storage,'account','bot'),first());
});

test('invalid persisted JSON, oversized payloads and unsupported versions are reported without deletion',()=>{
 const storage=memoryStorage();
 const key=selectionKey('account','bot');
 const good={schemaVersion:1,...first()};
 const invalid=[
  '', '{', 'null', '[]', '"selection"',
  JSON.stringify(first()),
  ...[0,2,-1,'1',null].map(schemaVersion=>JSON.stringify({...good,schemaVersion})),
  JSON.stringify({...good,shapeId:'unknown'}),
  JSON.stringify({...good,colorId:'unknown'}),
  JSON.stringify({...good,extra:true}),
  ' '.repeat(513)+JSON.stringify(good),
 ];
 for(const raw of invalid){
  storage.setItem(key,raw);
  assert.throws(()=>readPlushSelection(storage,'account','bot'));
  assert.equal(storage.getItem(key),raw);
 }
});

test('missing account or bot never accesses browser storage',()=>{
 const forbidden=()=>{assert.fail('storage must not be accessed with an invalid scope');};
 const storage={getItem:forbidden,setItem:forbidden,removeItem:forbidden};
 for(const [account,bot] of [['','bot'],['account',''],[' ','bot']]){
  assert.throws(()=>readPlushSelection(storage,account,bot));
  assert.throws(()=>writePlushSelection(storage,account,bot,first()));
  assert.throws(()=>clearPlushSelection(storage,account,bot));
 }
});

test('storage quota and access errors propagate instead of reporting a successful change',()=>{
 const quota=new Error('storage quota exceeded');
 const unavailable=new Error('storage unavailable');
 const storage={
  getItem:()=>{throw unavailable;},
  setItem:()=>{throw quota;},
  removeItem:()=>{throw unavailable;},
 };
 assert.throws(()=>writePlushSelection(storage,'account','bot',first()),error=>error===quota);
 assert.throws(()=>readPlushSelection(storage,'account','bot'),error=>error===unavailable);
 assert.throws(()=>clearPlushSelection(storage,'account','bot'),error=>error===unavailable);
});
