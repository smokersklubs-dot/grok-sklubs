import {parseGameProject,projectDigest} from "./creative-game-project.js";
const script=String.raw`
const base=JSON.parse(document.getElementById("data").textContent),maps=base.project.game.levels.map(l=>l.map.map(r=>r.split("")));
const board=document.getElementById("board"),status=document.getElementById("status"),output=document.getElementById("draft"),select=document.getElementById("level");
let level=0,tile="#";
base.project.game.levels.forEach((l,i)=>{const o=document.createElement("option");o.value=String(i);o.textContent=l.title;select.append(o);});
select.onchange=()=>{level=Number(select.value);draw();};
function solvable(rows){
 const w=rows[0].length,h=rows.length,all=rows.flat(),start=all.indexOf("S"),exit=all.indexOf("E");
 if(base.project.version===2&&rows.some((row,y)=>row[0]!=="#"||row[w-1]!=="#"||((y===0||y===h-1)&&row.some(t=>t!=="#"))))return false;
 if(start<0||exit<0||all.lastIndexOf("S")!==start||all.lastIndexOf("E")!==exit)return false;
 const count=all.filter(x=>x==="C").length;if(count<1||count>20)return false;
 const seen=new Set([start]),queue=[start];
 while(queue.length){const p=queue.shift(),x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(nx<0||nx>=w||ny<0||ny>=h)continue;const q=ny*w+nx;if(!seen.has(q)&&all[q]!=="#"&&all[q]!=="E"){seen.add(q);queue.push(q);}}}
 return all.every((t,i)=>t!=="C"||seen.has(i))&&[...seen].some(p=>Math.abs(p%w-exit%w)+Math.abs(Math.floor(p/w)-Math.floor(exit/w))===1);
}
function report(){
 const edits=[];maps.forEach((rows,l)=>rows.forEach((row,y)=>row.forEach((v,x)=>{if(v!==base.project.game.levels[l].map[y][x])edits.push({level:l,x,y,tile:v});})));
 const valid=maps.every(solvable)&&edits.length<=100;
 status.textContent=edits.length+" edits · "+(valid?"all levels solvable (local check)":"invalid draft: check spawn, exit, paths and edit limit");
 output.value=valid&&edits.length?JSON.stringify({expectedRevision:base.project.revision,expectedDigest:base.digest,edits},null,2):"";
 return valid;
}
function draw(){
 const rows=maps[level];board.style.gridTemplateColumns="repeat("+rows[0].length+",minmax(0,1fr))";board.replaceChildren();
 rows.forEach((row,y)=>row.forEach((v,x)=>{const b=document.createElement("button");b.type="button";b.className="cell";b.dataset.tile=v;b.textContent={"#":"■",".":"·","S":"◆","C":"✦","E":"▣"}[v];b.setAttribute("aria-label","Column "+(x+1)+", row "+(y+1)+", "+v);b.onclick=()=>{maps[level][y][x]=tile;draw();};board.append(b);}));
 report();
}
for(const b of document.querySelectorAll("[data-paint]"))b.onclick=()=>{tile=b.dataset.paint;for(const x of document.querySelectorAll("[data-paint]"))x.setAttribute("aria-pressed",String(x===b));};
document.getElementById("reset").onclick=()=>{maps[level]=base.project.game.levels[level].map.map(r=>r.split(""));draw();};
document.getElementById("title").textContent=base.project.game.title;draw();
`;
export function buildGameLevelEditor(raw:unknown){
 const project=parseGameProject(raw),digest=projectDigest(project),data=JSON.stringify({project,digest}).replace(/</g,"\\u003c");
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Level editor</title><style>*{box-sizing:border-box}body{margin:0;background:#111b26;color:#f5f7fa;font:15px system-ui}main{max-width:760px;margin:auto;padding:16px}h1{font-size:clamp(22px,5vw,36px)}small{color:#c3ccd9}button,select,textarea{font:inherit;background:#253545;color:#f5f7fa;border:1px solid #718398;border-radius:6px;padding:8px}button{cursor:pointer;min-height:44px}button[aria-pressed=true]{outline:2px solid #f4c578}button:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #f4c578;outline-offset:2px}.tools{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.board{display:grid;gap:2px;max-width:600px;margin:16px auto;overflow:hidden}.cell{padding:0;min-height:0;aspect-ratio:1;border:0;border-radius:3px;min-width:0;font-size:clamp(9px,3vw,20px)}.cell[data-tile="#"]{background:#0b1118;color:#677b8e}.cell[data-tile="S"],.cell[data-tile="C"]{color:#f4c578}.cell[data-tile="E"]{color:#9fe0a8}textarea{width:100%;height:160px}label{display:block;margin:10px 0}</style><main><small>SKLUBOT / LEVEL DESIGN</small><h1 id="title"></h1><label>Level <select id="level"></select></label><div class="tools" aria-label="Tile palette"><button data-paint="#" aria-pressed="true">Wall</button><button data-paint=".">Floor</button><button data-paint="S">Spawn</button><button data-paint="C">Crystal</button><button data-paint="E">Exit</button><button id="reset">Reset level</button></div><div id="board" class="board"></div><p id="status" role="status"></p><label>Revision-bound edit draft<textarea id="draft" readonly></textarea></label><p><small>Copy this draft to the conversation and request an edit on the original project. The server verifies all edits again. Invalid drafts cannot be exported. Nothing is saved automatically.</small></p></main><script id="data" type="application/json">'+data+'</script><script>'+script+'</script></html>';
 return {html,digest};
}
