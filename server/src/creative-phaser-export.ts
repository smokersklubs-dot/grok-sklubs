import {createHash} from "node:crypto";
import {parseGameProject,projectDigest} from "./creative-game-project.js";
import {recordExploration} from "./creative-game-replay.js";
const rules=`export function load(game,level=0,completedSteps=0){
 const tiles=game.levels[level].map.join("");
 return {level,player:tiles.indexOf("S"),tiles:tiles.replace("S","."),steps:0,completedSteps,won:false};
}
export function step(game,state,cmd){
 if(cmd==="restart")return load(game,state.level,state.completedSteps);
 if(cmd==="next")return !state.won?state:state.level===game.levels.length-1?load(game):load(game,state.level+1,state.completedSteps+state.steps);
 const moves={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
 if(!Object.hasOwn(moves,cmd))throw Error("Invalid command");
 if(state.won)return state;
 const w=game.levels[state.level].map[0].length,h=game.levels[state.level].map.length,[dx,dy]=moves[cmd],x=state.player%w+dx,y=Math.floor(state.player/w)+dy;
 if(x<0||x>=w||y<0||y>=h)return state;
 const player=y*w+x,t=state.tiles[player];
 if(t==="#"||t==="E"&&state.tiles.includes("C"))return state;
 return {...state,player,steps:state.steps+1,tiles:t==="C"?state.tiles.slice(0,player)+"."+state.tiles.slice(player+1):state.tiles,won:t==="E"};
}
`;
const runner=`import {readFileSync} from "node:fs";
import {load,step} from "./rules.mjs";
const game=JSON.parse(readFileSync(new URL("./game.json",import.meta.url),"utf8")),manifest=JSON.parse(readFileSync(new URL("./manifest.json",import.meta.url),"utf8")),c=JSON.parse(readFileSync(new URL("./case.json",import.meta.url),"utf8"));
if(c.gameDigest!==manifest.gameDigest||!Array.isArray(c.inputs)||c.inputs.length>2000)throw Error("Invalid replay case");
const trace=[load(game)];
for(const input of c.inputs)trace.push(step(game,trace.at(-1),input));
console.log(JSON.stringify({gameDigest:manifest.gameDigest,tapeUsed:0,trace}));
`;
const main=`import {load,step} from "./rules.mjs";
const status=document.querySelector("#status");
if(!globalThis.Phaser||Phaser.VERSION!=="3.90.0"){status.textContent="Reviewed local Phaser 3.90.0 runtime missing; see README.";throw Error("Runtime unavailable");}
const game=await fetch("./game.json").then(r=>{if(!r.ok)throw Error("Game data missing");return r.json();});
document.querySelector("h1").textContent=game.title;
let state=load(game),scene=null;
const palette={noir:[0x16212d,0x344c60,0xf4c578],ocean:[0x0b2638,0x205268,0x9ce9ef],forest:[0x12271e,0x365746,0xe5cc91]}[game.theme];
class Board extends Phaser.Scene{
 create(){scene=this;this.g=this.add.graphics();this.marker=this.add.circle(0,0,10,palette[2]).setDepth(2);this.draw(false);}
 draw(animate){
  const level=game.levels[state.level],w=level.map[0].length,h=level.map.length,size=Math.min(34,Math.floor(600/w),Math.floor(480/h)),ox=(640-w*size)/2,oy=(520-h*size)/2;
  this.g.clear();
  for(let i=0;i<state.tiles.length;i++){const t=state.tiles[i],x=ox+i%w*size,y=oy+Math.floor(i/w)*size;
   this.g.fillStyle(t==="#"?0x0a1018:palette[1],1);this.g.fillRoundedRect(x+1,y+1,size-2,size-2,3);
   if(t==="C"){this.g.fillStyle(palette[2]);this.g.fillCircle(x+size/2,y+size/2,size*.18);}
   if(t==="E"){this.g.lineStyle(2,state.tiles.includes("C")?0x8897ab:0x9fe0a8);this.g.strokeRect(x+size*.22,y+size*.22,size*.56,size*.56);}
  }
  this.tweens.killTweensOf(this.marker);this.marker.setRadius(size*.30);
  const x=ox+(state.player%w+.5)*size,y=oy+(Math.floor(state.player/w)+.5)*size;
  if(animate)this.tweens.add({targets:this.marker,x,y,duration:100,ease:"Sine.Out"});else this.marker.setPosition(x,y);
  const remaining=state.tiles.split("C").length-1,total=level.map.join("").split("C").length-1;
  status.textContent=level.title+" | Moves "+(state.steps+state.completedSteps)+" | Inventory "+(total-remaining)+"/"+total+(state.won?" | Complete!":"");
  document.querySelector("#next").disabled=!state.won;
 }
}
function command(cmd){if(!scene)return;const old=state;state=step(game,state,cmd);scene.draw(old.level===state.level&&old.player!==state.player&&cmd!=="restart"&&cmd!=="next");}
document.querySelectorAll("[data-command]").forEach(b=>b.onclick=()=>command(b.dataset.command));
window.addEventListener("keydown",e=>{const key={ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right",r:"restart",Enter:"next"}[e.key];if(key&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target.tagName!=="BUTTON"){e.preventDefault();command(key);}});
new Phaser.Game({type:Phaser.AUTO,parent:"board",width:640,height:520,backgroundColor:palette[0],scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},scene:Board,render:{antialias:true}});
`;
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phaser exploration</title><style>*{box-sizing:border-box}body{margin:0;background:#111b26;color:#f5f7fa;font:16px system-ui}main{max-width:740px;margin:auto;padding:16px}#board{height:clamp(240px,65vw,520px)}nav{display:flex;flex-wrap:wrap;gap:8px}button{font:inherit;min-height:44px;background:#344c60;color:white;border:1px solid #8796a7;border-radius:6px;padding:8px 14px}button:disabled{opacity:.5}</style><main><h1>Exploration</h1><p id="status" role="status">Loading</p><div id="board"></div><nav><button data-command="up">Up</button><button data-command="down">Down</button><button data-command="left">Left</button><button data-command="right">Right</button><button data-command="restart">Restart</button><button id="next" data-command="next" disabled>Next</button></nav><p>Local technical prototype. Grid collisions; no continuous physics.</p></main><script src="./vendor/phaser.min.js"></script><script type="module" src="./game.mjs"></script></html>';
export function buildPhaserProject(raw:unknown,inputs:unknown=[]){
 const p=parseGameProject(raw);if(p.version!==1||p.spec.engine!=="phaser"||p.spec.platform!=="chat-web")throw Error("Select Phaser web target");
 const reference=recordExploration(p.game,inputs);
 const files=[{path:"index.html",content:html},{path:"game.mjs",content:main},{path:"rules.mjs",content:rules},{path:"replay.mjs",content:runner},{path:"game.json",content:JSON.stringify(p.game,null,2)},{path:"game-project.json",content:JSON.stringify(p,null,2)},{path:"manifest.json",content:JSON.stringify({version:1,gameDigest:reference.gameDigest,projectDigest:projectDigest(p),runtime:"phaser@3.90.0",engineVerified:false},null,2)},{path:"case.json",content:JSON.stringify({gameDigest:reference.gameDigest,inputs:reference.inputs},null,2)},{path:"expected-reference.json",content:JSON.stringify(reference,null,2)},{path:"README.md",content:"# Editable Phaser 3.90.0 source\n\nSupply a reviewed official Phaser 3.90.0 MIT distribution as vendor/phaser.min.js, verify package integrity and preserve its license. Serve this directory on a local HTTP server; never enable public sharing by default. No runtime is bundled or installed. No CDN. Run node replay.mjs for the independent JS rules trace; this alone does not verify actual Phaser rendering. Source and level JSON are editable.\n"}];
 return {files,manifest:files.map(f=>({path:f.path,sha256:createHash("sha256").update(f.content).digest("hex"),bytes:Buffer.byteLength(f.content)})),projectDigest:projectDigest(p),gameDigest:reference.gameDigest,engineVerified:false,rendered:false};
}
