import test from 'node:test';import assert from 'node:assert/strict';import {buildGodot3D,gridReplay} from './godot3d.mjs';import {demoRows} from './rules.mjs';import {generateWorld} from './world.mjs';
test('native 3D sources and deterministic grid replay',()=>{const p=buildGodot3D(demoRows);assert.equal(p.files.length,8);assert.equal(p.expected.at(-1).won,true);assert.equal(p.engineVerified,false);assert.deepEqual(p,buildGodot3D(demoRows));assert.ok(p.files.some(f=>f.path==='main.gd'&&f.content.includes('MeshInstance3D')));});
test('grid fixture reaches victory on generated maps',()=>{for(let i=0;i<32;i++)assert.equal(gridReplay(generateWorld(i)).expected.at(-1).won,true);});

test('reference replay never selects a collected crystal or enters a locked exit',()=>{
 const rows=["#######","#S.C.E#","#.....#","#C....#","#######"],r=gridReplay(rows);
 let x=1,z=1;const remaining=new Set(["3:1","1:3"]);
 for(const [i,cmd] of r.inputs.entries()){const d={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[cmd];x+=d[0];z+=d[1];assert.notEqual(rows[z][x],"#");if(rows[z][x]==="E")assert.equal(remaining.size,0);remaining.delete(x+":"+z);assert.deepEqual(r.expected[i+1],{x,z,remaining:remaining.size,won:rows[z][x]==="E"});}
 assert.equal(r.expected.at(-1).won,true);
});
