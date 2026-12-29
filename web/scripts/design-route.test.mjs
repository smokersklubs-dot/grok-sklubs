import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {combineDesignCatalog,isGraphicDesignId,designSearch,designIdFromAddress,isDesignAddress,registerDesignLeave,mayLeaveDesign,activeDesignId} from '../src/lib/designRoute.ts';
import {searchFor} from '../src/lib/destinations.ts';
test('canonical and legacy addresses preserve a validated design identifier',()=>{
 for(const q of ['?studio=design&design=dsg_ab12','?view=design&design=dsg_ab12','?view=home&studio=design&design=dsg_ab12']) {
  assert.ok(isDesignAddress(q)); assert.equal(designIdFromAddress(q),'dsg_ab12');
  assert.equal(designSearch(designIdFromAddress(q)),'?view=design&design=dsg_ab12');
 }
 for(const q of ['?view=home&design=dsg_ab12','?view=design&design=../admin','?view=design&design=%2F','?view=design&design=']) assert.equal(designIdFromAddress(q),null);
 assert.equal(searchFor('home','?view=design&design=dsg_ab12',null),'?view=home');
 assert.equal(searchFor('home','?studio=design&design=dsg_ab12&connect=github',null),'?connect=github&view=home');
});
test('leave check is tied to account and exact mounted design; stale cleanup cannot erase a new editor',()=>{
 let calls=0; const old=registerDesignLeave('a','dsg_a',()=>{calls++;return false;});
 assert.equal(mayLeaveDesign('a'),false);assert.equal(mayLeaveDesign('b'),true);assert.equal(calls,1);
 assert.equal(activeDesignId('b'),null); assert.equal(activeDesignId('a'),'dsg_a');
 const newer=registerDesignLeave('b','dsg_b',()=>true);old();assert.equal(activeDesignId('b'),'dsg_b');
 newer();assert.equal(activeDesignId('b'),null);
});
test('the actual App uses the single native Design view; legacy modal remains explicitly accessible',()=>{
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');const design=readFileSync(new URL('../src/components/design/DesignStudio.tsx',import.meta.url),'utf8');
 assert.match(app,/lazy\(\(\) => import\("\.\/components\/design\/DesignStudio"\)\)/);
 assert.match(app,/view === "design" \? <Suspense fallback=\{ViewFallback\}><DesignStudio \/><\/Suspense>/);
 assert.match(app,/modal\?\.kind === "designStudio".*<CanvixStudio/);
 assert.match(design,/openModal\(\{ kind: "designStudio" \}\)/);
 assert.doesNotMatch(app,/get\("studio"\) === "design"/);
});
test('both editors namespace their overlapping selectors',()=>{
 for(const [path,scope] of [['../src/components/DesignStudio.css','.ds-modal'],['../src/components/design/DesignStudio.css','.ds-native-shell']]){
  const css=readFileSync(new URL(path,import.meta.url),'utf8');
  assert.ok(css.includes(`:where(${scope}) .ds-tool`));
  assert.ok(css.includes(`:where(${scope}) .ds-chip`));
  assert.doesNotMatch(css,/^\s*\.ds-tool\s*\{/m);
 }
});

test('one catalogue retains native and graphics projects, stable IDs and original versions',()=>{
 const graphic='7d209a38-3ce7-4a2d-b80d-b3ec70330751';
 const native=[{id:'dsg_x',title:'Same title',studio:'web',version:3,updatedAt:10,thumb:'svg'}];
 const old=[{id:graphic,title:'Same title',version:9,updatedAt:15}];
 const list=combineDesignCatalog(native,old);
 assert.deepEqual(list.map(({engine,id,version})=>({engine,id,version})),[{engine:'graphic',id:graphic,version:9},{engine:'native',id:'dsg_x',version:3}]);
 assert.equal(list[0].studio,'graphic');assert.equal(list[1].studio,'web');
 assert.equal(isGraphicDesignId(graphic),true);assert.equal(isGraphicDesignId('dsg_x'),false);
 assert.equal(old[0].version,9);assert.equal(native[0].version,3);
});
