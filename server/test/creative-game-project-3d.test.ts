import test from "node:test";import assert from "node:assert/strict";
import {parseGameProject,projectDigest,editGameLevels} from "../src/creative-game-project.js";
const spec={version:1,revision:1,title:"3D Synthetic",genre:"Puzzle",dimension:"3d",engine:"godot",platform:"desktop",loop:"Collect and exit",artDirection:"Original synthetic fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:spec.title,theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
const p={version:2,revision:1,spec,game};
test("version 2 persists editable bounded 3D grid while v1 remains 2D",()=>{assert.equal(parseGameProject(p).version,2);assert.throws(()=>parseGameProject({...p,version:1}));assert.throws(()=>parseGameProject({...p,spec:{...spec,engine:"unity"}}));assert.throws(()=>parseGameProject({...p,game:{...game,levels:[...game.levels,...game.levels]}}));const next=editGameLevels(p,1,projectDigest(p),[{level:0,x:1,y:1,tile:"."},{level:0,x:2,y:1,tile:"S"}]);assert.equal(next.version,2);assert.equal(next.revision,2);assert.throws(()=>editGameLevels(p,1,projectDigest(p),[{level:0,x:0,y:1,tile:"."}]));});

import {buildGodot3DProject} from "../src/creative-godot3d-export.js";
import {buildGodotProject} from "../src/creative-godot-export.js";
import {createHash} from "node:crypto";
test("private 3D source generator produces editable project and reference, not engine proof",()=>{const out=buildGodot3DProject(p);assert.equal(out.engineVerified,false);assert.equal(out.files.length,9);const files=new Map(out.files.map(f=>[f.path,f.content]));assert.ok(files.get("main.gd")?.includes("MeshInstance3D"));const replay=JSON.parse(files.get("replay.json")!);assert.equal(replay.expected.at(-1).won,true);assert.equal(replay.expected.length,replay.inputs.length+1);for(const file of out.manifest)assert.equal(file.sha256,createHash("sha256").update(files.get(file.path)!).digest("hex"));assert.throws(()=>buildGodotProject(p));assert.throws(()=>buildGodot3DProject({...p,spec:{...spec,engine:"three-js",platform:"chat-web"}}));});

import {registerGameAsset} from "../src/creative-game-project.js";
test("asset catalog is revision bound and rejects duplicate or unreviewed entries",()=>{const a={id:"scout",description:"Original fixture",sha256:"a".repeat(64),rights:"original"};const n=registerGameAsset(p,1,projectDigest(p),a);assert.equal(n.revision,2);assert.equal(n.spec.assets[0].sha256,a.sha256);assert.throws(()=>registerGameAsset(n,1,projectDigest(p),a));assert.throws(()=>registerGameAsset(n,2,projectDigest(n),a));assert.throws(()=>registerGameAsset(p,1,projectDigest(p),{...a,rights:"unreviewed"}));});
