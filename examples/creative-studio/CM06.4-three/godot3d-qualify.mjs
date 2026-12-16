import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import assert from 'node:assert/strict';import {buildGodot3D} from './godot3d.mjs';import {demoRows} from './rules.mjs';
const binary=process.env.GODOT_BIN;if(!binary)throw Error('Set GODOT_BIN to an explicitly installed Godot 4 executable');
const exe=resolve(binary),run=promisify(execFile),options={timeout:60000,maxBuffer:2*1024*1024};
const version=await run(exe,['--version'],options);assert.match(version.stdout,/^4\./);
const dir=await mkdtemp(join(tmpdir(),'cm064-godot-'));
try{const p=buildGodot3D(demoRows);for(const f of p.files)await writeFile(join(dir,f.path),f.content,{flag:'wx'});
 const scene=await run(exe,['--headless','--path',dir,'--quit-after','5'],options);assert.doesNotMatch(scene.stdout+scene.stderr,/SCRIPT ERROR|Parse Error|Failed to load script|ERROR:/i);
 const out=await run(exe,['--headless','--path',dir,'--script','replay.gd'],options);assert.doesNotMatch(out.stdout+out.stderr,/SCRIPT ERROR|Parse Error|Failed to load script|ERROR:/i);
 const line=out.stdout.split(/\r?\n/).find(s=>s.startsWith('CM064_TRACE='));assert.ok(line,'Godot trace absent');assert.deepEqual(JSON.parse(line.slice('CM064_TRACE='.length)),p.expected);
 console.log(JSON.stringify({version:version.stdout.trim(),sceneStarted:true,gridStates:p.expected.length,parity:true,physicsParity:false}));
}finally{await rm(dir,{recursive:true,force:true});}
