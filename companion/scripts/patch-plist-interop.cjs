'use strict';
// electron-builder 27.0.0-alpha.17 still imports the old CJS default of plist.
// plist 5.0.1 fixes the security advisory and exports parse/build as ESM named exports.
// This exact, version-checked import-only compatibility patch is applied on npm ci;
// no vulnerable version, audit suppression, package code copy, or network step.
// Remove when the pinned upstream packagers support the fixed plist API themselves.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..','node_modules');
const checkOnly=process.argv.includes('--check');
const version=(name)=>JSON.parse(fs.readFileSync(path.join(root,name,'package.json'),'utf8')).version;
assert.equal(version('plist'),'5.0.1');
const specs=[
  ['@electron/osx-sign','2.7.2',['dist/sign.js','dist/pkg-utils/pkg.js','dist/util-entitlements.js','dist/util-provisioning-profiles.js']],
  ['@electron/universal','3.0.6',['dist/index.js']],
  ['app-builder-lib','27.0.0-alpha.17',['dist/util/mac/macosIconComposer.js','dist/util/mac/plist.js']]
];
for(const [name,want,files] of specs){
  assert.equal(version(name),want,'Re-qualify plist interop after a packager version change');
  for(const file of files){
    const target=path.join(root,name,file);
    const before=fs.readFileSync(target,'utf8');
    const original=/^import (plist(?:_1)?) from (['"])plist\2;$/gm;
    const patched=/^import \* as (plist(?:_1)?) from (['"])plist\2;$/gm;
    if(checkOnly||[...before.matchAll(patched)].length===1){
      assert.equal([...before.matchAll(patched)].length,1,target+' missing compatible import');
      assert.equal([...before.matchAll(original)].length,0,target+' still imports missing default');
      continue;
    }
    assert.equal([...before.matchAll(original)].length,1,target+' unexpected upstream source');
    const after=before.replace(original,'import * as $1 from $2plist$2;');
    assert.equal([...after.matchAll(patched)].length,1);
    fs.writeFileSync(target,after);
  }
}
console.log('Verified secure plist ESM interop for the exact locked Electron packagers.');
