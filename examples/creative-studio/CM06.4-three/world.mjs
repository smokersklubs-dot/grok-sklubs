import {groundHeight} from './rules.mjs';
export function route(rows,from,to,exitOpen=false){
 const key=p=>`${p.x}:${p.z}`,valid=p=>Number.isInteger(p.x)&&Number.isInteger(p.z)&&!!rows[p.z]?.[p.x]&&rows[p.z][p.x]!=="#"&&(exitOpen||rows[p.z][p.x]!=="E");
 if(!valid(from)||!valid(to))return [];
 const q=[{x:from.x,z:from.z}],prev=new Map([[key(from),null]]);
 for(let i=0;i<q.length;i++){const p=q[i];if(key(p)===key(to)){const result=[];for(let n=p;n;n=prev.get(key(n)))result.push(n);return result.reverse();}for(const [dx,dz] of [[1,0],[0,1],[-1,0],[0,-1]]){const n={x:p.x+dx,z:p.z+dz};if(valid(n)&&!prev.has(key(n))){prev.set(key(n),p);q.push(n);}}}return [];
}

export function generateWorld(seed,size=11){
 if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(size)||size<7||size>17||size%2===0)throw Error("Invalid world configuration");
 let s=seed>>>0;const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const grid=Array.from({length:size},()=>Array(size).fill("#"));grid[1][1]=".";const stack=[[1,1]];
 while(stack.length){const [x,z]=stack.at(-1),options=[[2,0],[0,2],[-2,0],[0,-2]].filter(([dx,dz])=>x+dx>0&&z+dz>0&&x+dx<size-1&&z+dz<size-1&&grid[z+dz][x+dx]==="#");if(!options.length){stack.pop();continue;}const [dx,dz]=options[Math.floor(rand()*options.length)];grid[z+dz/2][x+dx/2]=".";grid[z+dz][x+dx]=".";stack.push([x+dx,z+dz]);}
 const candidates=[];for(let z=1;z<size-1;z++)for(let x=1;x<size-1;x++)if(grid[z][x]==="."&&(x!==1||z!==1))candidates.push({x,z});
 const dead=candidates.filter(p=>[[1,0],[0,1],[-1,0],[0,-1]].filter(([dx,dz])=>grid[p.z+dz][p.x+dx]===".").length===1);const exit=dead[Math.floor(rand()*dead.length)];if(!exit)throw Error("No exit");grid[exit.z][exit.x]="E";
 const pool=candidates.filter(p=>p.x!==exit.x||p.z!==exit.z);for(let i=0;i<3;i++){const [c]=pool.splice(Math.floor(rand()*pool.length),1);grid[c.z][c.x]="C";}grid[1][1]="S";return grid.map(row=>row.join(""));
}

export function guideTarget(rows,position,inventory){
 const goals=[];let exit=null;for(let z=0;z<rows.length;z++)for(let x=0;x<rows[z].length;x++){if(rows[z][x]==="C"&&!inventory.includes(`${x}:${z}`))goals.push({x,z});if(rows[z][x]==="E")exit={x,z};}
 const paths=(goals.length?goals:[exit]).filter(Boolean).map(goal=>route(rows,position,goal,!goals.length)).filter(p=>p.length).sort((a,b)=>a.length-b.length);
 return paths[0]??[];
}

export function questState(level,state){const total=level.crystals.length,n=state.inventory.length;return {id:"crystal-vault",stage:state.won?"completed":n===total?"exit":"collect",collected:n,total,dialogue:state.won?"Mission accomplie.":n===total?"Tous les cristaux sont réunis. Rejoins la sortie.":`Il reste ${total-n} cristal(aux). Suis le guide.`};}

export function inventoryItems(level,state){return state.inventory.map(id=>{if(!level.crystals.some(c=>c.id===id))throw Error("Unknown item");return {id,kind:"crystal",quantity:1,stackLimit:1};});}

export function editWorld(rows,edits,validate){
 if(!Array.isArray(edits)||edits.length<1||edits.length>100)throw Error("Invalid edits");validate(rows);const copy=rows.map(r=>[...r]),seen=new Set();for(const e of edits){if(!e||!Number.isInteger(e.x)||!Number.isInteger(e.z)||!copy[e.z]?.[e.x]||typeof e.tile!=="string"||!["#",".","S","C","E"].includes(e.tile))throw Error("Invalid edit");const k=`${e.x}:${e.z}`;if(seen.has(k))throw Error("Duplicate edit");seen.add(k);copy[e.z][e.x]=e.tile;}const next=copy.map(r=>r.join(""));validate(next);return next;
}

export function makeSave(rows,level,state,position){
 const save={version:1,rows:[...rows],...(level.profile?{profile:level.profile}:{}),state:{inventory:[...state.inventory],won:state.won,tick:state.tick},position:{x:position.x,y:position.y,z:position.z}};return validateSave(save,rows,level);
}

export function validateSave(raw,rows,level){
 if(!raw||raw.version!==1||(raw.profile??'flat')!==(level.profile??'flat')||JSON.stringify(raw.rows)!==JSON.stringify(rows))throw Error("Save world mismatch");const s=raw.state,p=raw.position;
 if(!s||!Array.isArray(s.inventory)||s.inventory.length>level.crystals.length||new Set(s.inventory).size!==s.inventory.length||s.inventory.some(id=>!level.crystals.some(c=>c.id===id))||typeof s.won!=="boolean"||!Number.isSafeInteger(s.tick)||s.tick<0||s.tick>100000000||s.tick<s.inventory.length||s.won&&s.inventory.length!==level.crystals.length)throw Error("Invalid save state");
 if(!p||![p.x,p.y,p.z].every(Number.isFinite)||p.x<.75||p.z<.75||p.x>level.width-1.75||p.z>level.height-1.75||p.y<(level.profile?.startsWith('relief')?.54+groundHeight(level,p.x,p.z):.59)||p.y>4||level.walls.some(w=>{const dx=Math.max(0,Math.abs(w.x-p.x)-.5),dz=Math.max(0,Math.abs(w.z-p.z)-.5);return Math.hypot(dx,dz)<.27;}))throw Error("Unsafe saved position");
 if(s.won&&Math.hypot(p.x-level.exit.x,p.z-level.exit.z)>=.38)throw Error("Invalid victory position");
 return {version:1,rows:[...rows],...(level.profile?{profile:level.profile}:{}),state:{inventory:[...s.inventory],won:s.won,tick:s.tick},position:{x:p.x,y:p.y,z:p.z}};
}

export function replayRules(level,poses,advance,initialState){
 if(!Array.isArray(poses)||poses.length>36000)throw Error("Replay too large");let state=initialState();const events=[];for(let i=0;i<poses.length;i++){const next=advance(level,state,poses[i]);state=next.state;for(const e of next.events)events.push({tick:i+1,...e});}return {state,events};
}
