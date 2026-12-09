export function parseLevel(rows){
 if(!Array.isArray(rows)||rows.length<5||rows.length>18||typeof rows[0]!=="string"||rows[0].length<5||rows[0].length>18)throw Error("Invalid level");
 const w=rows[0].length,h=rows.length, walls=[],crystals=[];let spawn=null,exit=null;
 for(let z=0;z<h;z++){if(typeof rows[z]!=="string"||rows[z].length!==w||!/^[#.SCE]+$/.test(rows[z]))throw Error("Invalid row");for(let x=0;x<w;x++){const t=rows[z][x],p={x,z};if((x===0||z===0||x===w-1||z===h-1)&&t!=="#")throw Error("3D level must be enclosed");if(t==="#")walls.push(p);if(t==="S"){if(spawn)throw Error("Duplicate spawn");spawn=p;}if(t==="E"){if(exit)throw Error("Duplicate exit");exit=p;}if(t==="C")crystals.push({id:`${x}:${z}`,...p});}}
 if(!spawn||!exit||crystals.length<1||crystals.length>20)throw Error("Missing level entities");
 const q=[spawn],seen=new Set([`${spawn.x}:${spawn.z}`]);for(let i=0;i<q.length;i++){const p=q[i];for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){const x=p.x+dx,z=p.z+dz,k=`${x}:${z}`,t=rows[z]?.[x];if(t&&t!=="#"&&t!=="E"&&!seen.has(k)){seen.add(k);q.push({x,z});}}}
 if(crystals.some(c=>!seen.has(c.id))||!q.some(p=>Math.abs(p.x-exit.x)+Math.abs(p.z-exit.z)===1))throw Error("Unsolvable level");
 return {width:w,height:h,walls,crystals,spawn,exit};
}

export function movement(x,z){if(!Number.isFinite(x)||!Number.isFinite(z))throw Error("Invalid input");const d=Math.max(1,Math.hypot(x,z));return {x:x/d,z:z/d};}

export function initialState(){return {inventory:[],won:false,tick:0};}

export function advance(level,state,position){if(![position.x,position.y,position.z].every(Number.isFinite))throw Error("Invalid pose");if(state.won)return {state,events:[]};const inventory=[...state.inventory],events=[];const near=p=>Math.hypot(position.x-p.x,position.z-p.z)<0.38&&Math.abs(position.y-0.65)<0.75;
 for(const c of level.crystals)if(!inventory.includes(c.id)&&near(c)){inventory.push(c.id);events.push({type:"collect",id:c.id});}
 const won=inventory.length===level.crystals.length&&near(level.exit);if(won)events.push({type:"win"});
 return {state:{inventory,won,tick:state.tick+1},events};
}
export const demoRows=["#########","#S..#..C#","#...#...#","#.......#","#.###...#","#C.....E#","#########"];
