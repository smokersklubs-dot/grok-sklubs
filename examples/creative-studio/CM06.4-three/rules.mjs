export function parseLevel(rows,profile='flat'){
 if(!['flat','relief-v1'].includes(profile))throw Error('Unknown terrain profile');
 if(!Array.isArray(rows)||rows.length<5||rows.length>18||typeof rows[0]!=="string"||rows[0].length<5||rows[0].length>18)throw Error("Invalid level");
 const w=rows[0].length,h=rows.length, walls=[],crystals=[];let spawn=null,exit=null;
 for(let z=0;z<h;z++){if(typeof rows[z]!=="string"||rows[z].length!==w||!/^[#.SCE]+$/.test(rows[z]))throw Error("Invalid row");for(let x=0;x<w;x++){const t=rows[z][x],p={x,z};if((x===0||z===0||x===w-1||z===h-1)&&t!=="#")throw Error("3D level must be enclosed");if(t==="#")walls.push(p);if(t==="S"){if(spawn)throw Error("Duplicate spawn");spawn=p;}if(t==="E"){if(exit)throw Error("Duplicate exit");exit=p;}if(t==="C")crystals.push({id:`${x}:${z}`,...p});}}
 if(!spawn||!exit||crystals.length<1||crystals.length>20)throw Error("Missing level entities");
 const q=[spawn],seen=new Set([`${spawn.x}:${spawn.z}`]);for(let i=0;i<q.length;i++){const p=q[i];for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){const x=p.x+dx,z=p.z+dz,k=`${x}:${z}`,t=rows[z]?.[x];if(t&&t!=="#"&&t!=="E"&&!seen.has(k)){seen.add(k);q.push({x,z});}}}
 if(crystals.some(c=>!seen.has(c.id))||!q.some(p=>Math.abs(p.x-exit.x)+Math.abs(p.z-exit.z)===1))throw Error("Unsolvable level");
 return {width:w,height:h,walls,crystals,spawn,exit,...(profile==='relief-v1'?{profile}: {})};
}

// Shared deterministic heightfield. Vertices are spaced by 0.5 units; the diagonal matches Rapier's trimesh.
export function reliefSurface(level){
 if(level.profile!=='relief-v1')throw Error('Relief profile required');
 const span=Math.max(level.width,level.height),size=span*2+1,centerX=(level.width-1)/2,centerZ=(level.height-1)/2;
 const heights=Array.from({length:size*size},(_,i)=>{const x=(i%size)*.5-span/2+centerX,z=Math.floor(i/size)*.5-span/2+centerZ;return .28+.16*Math.sin(x*.65)+.10*Math.cos(z*.75);});
 return {size,span,centerX,centerZ,heights};
}
export function groundHeight(level,x,z){
 if(level.profile!=='relief-v1')return 0;
 const span=Math.max(level.width,level.height),cx=(level.width-1)/2,cz=(level.height-1)/2;
 const u=Math.max(0,Math.min(span*2-1e-8,(x-cx+span/2)*2)),v=Math.max(0,Math.min(span*2-1e-8,(z-cz+span/2)*2)),i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
 const height=(i,j)=>.28+.16*Math.sin((i*.5-span/2+cx)*.65)+.10*Math.cos((j*.5-span/2+cz)*.75);
 const h00=height(i,j),h10=height(i+1,j),h01=height(i,j+1),h11=height(i+1,j+1);
 return a+b<=1?h00+(h10-h00)*a+(h01-h00)*b:h11+(h01-h11)*(1-a)+(h10-h11)*(1-b);
}

export function movement(x,z){if(!Number.isFinite(x)||!Number.isFinite(z))throw Error("Invalid input");const d=Math.max(1,Math.hypot(x,z));return {x:x/d,z:z/d};}

export function initialState(){return {inventory:[],won:false,tick:0};}

export function advance(level,state,position){if(![position.x,position.y,position.z].every(Number.isFinite))throw Error("Invalid pose");if(state.won)return {state,events:[]};const inventory=[...state.inventory],events=[];const near=p=>Math.hypot(position.x-p.x,position.z-p.z)<0.38&&Math.abs(position.y-(0.65+groundHeight(level,p.x,p.z)))<0.75;
 for(const c of level.crystals)if(!inventory.includes(c.id)&&near(c)){inventory.push(c.id);events.push({type:"collect",id:c.id});}
 const won=inventory.length===level.crystals.length&&near(level.exit);if(won)events.push({type:"win"});
 return {state:{inventory,won,tick:state.tick+1},events};
}
export const demoRows=["#########","#S..#..C#","#...#...#","#.......#","#.###...#","#C.....E#","#########"];
