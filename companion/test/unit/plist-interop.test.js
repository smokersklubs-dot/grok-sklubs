'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const dir=path.join(__dirname,'..','..');
test('the exact secure package has the plist interface actually used by Electron packagers',()=>{
  execFileSync(process.execPath,['scripts/patch-plist-interop.cjs','--check'],{cwd:dir,stdio:'pipe',timeout:10000});
  const plist=require('plist');
  assert.deepEqual(plist.parse(plist.build({Ollobu:true})),{Ollobu:true});
  // Importing the actual builder loads its macOS packager modules even on Linux.
  const cli=execFileSync(process.execPath,['node_modules/electron-builder/cli.js','--version'],{cwd:dir,encoding:'utf8',timeout:20000}).trim();
  assert.equal(cli,require('../../package.json').version);
  assert.equal(JSON.parse(require('node:fs').readFileSync(path.join(dir,'node_modules/electron-builder/package.json'),'utf8')).version,'27.0.0-alpha.17');
});
