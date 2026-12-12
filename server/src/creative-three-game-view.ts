import {parseGameProject,projectDigest} from "./creative-game-project.js";
import {threeRuntime} from "./creative-three-view.js";
const script=String.raw`
const status=document.getElementById("status"),canvas=document.querySelector("canvas");
try{
 const {THREE}=globalThis.SKLUBOT_THREE,data=JSON.parse(document.getElementById("game-data").textContent),rows=data.rows,w=rows[0].length,h=rows.length;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x122232);const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));
 const camera=new THREE.PerspectiveCamera(49,1,.1,100),center=new THREE.Vector3((w-1)/2,0,(h-1)/2);
 camera.position.set(center.x,Math.max(w,h)*1.3,center.z+Math.max(w,h)*.8);camera.lookAt(center);
 scene.add(new THREE.HemisphereLight(0xcbeaff,0x293f31,2));const sun=new THREE.DirectionalLight(0xffe6c6,2.4);sun.position.set(6,12,4);scene.add(sun);
 const material=c=>new THREE.MeshStandardMaterial({color:c,roughness:.7}),wall=material(0x4c6074),floor=material(0x29414a),crystal=material(0x55dcec),avatarMat=material(0x9de6ae),gateMat=material(0xe27668);
 const box=(x,y,z,a,b,c,m)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(a,b,c),m);o.position.set(x,y,z);scene.add(o);return o;};
 box(center.x,-.15,center.z,w,.3,h,floor);const gems=new Map();let start,exit;
 for(let z=0;z<h;z++)for(let x=0;x<w;x++){const t=rows[z][x];if(t==="#")box(x,.75,z,1,1.5,1,wall);if(t==="S")start={x,z};if(t==="E")exit={x,z};if(t==="C"){const o=new THREE.Mesh(new THREE.OctahedronGeometry(.25),crystal);o.position.set(x,.5,z);scene.add(o);gems.set(x+":"+z,o);}}
 const portal=box(exit.x,.035,exit.z,.8,.07,.8,gateMat),player=new THREE.Mesh(new THREE.CapsuleGeometry(.22,.55,5,12),avatarMat);scene.add(player);
 let p,remaining,won,moves,disposed=false,raf=0;const key=(x,z)=>x+":"+z;
 function draw(){player.position.set(p.x,.5,p.z);for(const [id,g] of gems)g.visible=remaining.has(id);portal.material.color.setHex(remaining.size?0xe27668:0x79e8a7);status.textContent=won?"Victory!":"Crystals remaining: "+remaining.size+" · Moves: "+moves;status.dataset.won=String(won);}
 function reset(){p={...start};remaining=new Set(gems.keys());won=false;moves=0;draw();}
 function step(cmd){if(won)return;const d={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]}[cmd];if(!d)return;const x=p.x+d[0],z=p.z+d[1],t=rows[z]?.[x];if(!t||t==="#"||t==="E"&&remaining.size)return;p={x,z};moves++;remaining.delete(key(x,z));won=t==="E"&&remaining.size===0;draw();}
 document.querySelectorAll("[data-move]").forEach(b=>b.onclick=()=>step(b.dataset.move));document.getElementById("reset").onclick=reset;
 addEventListener("keydown",e=>{const d={ArrowLeft:"left",ArrowRight:"right",ArrowUp:"up",ArrowDown:"down"}[e.key];if(d&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target.tagName!=="BUTTON"){e.preventDefault();step(d);}});
 document.getElementById("title").textContent=data.title;reset();
 let lw=0,lh=0;function frame(){if(disposed)return;const cw=Math.min(1600,Math.max(1,canvas.clientWidth)),ch=Math.min(900,Math.max(1,canvas.clientHeight));if(cw!==lw||ch!==lh){renderer.setSize(cw,ch,false);camera.aspect=cw/ch;camera.updateProjectionMatrix();lw=cw;lh=ch;}if(!document.hidden)renderer.render(scene,camera);raf=requestAnimationFrame(frame);}raf=requestAnimationFrame(frame);
 function dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(raf);const g=new Set(),m=new Set();scene.traverse(o=>{if(o.geometry)g.add(o.geometry);if(o.material)m.add(o.material);});g.forEach(x=>x.dispose());m.forEach(x=>x.dispose());renderer.dispose();}
 addEventListener("pagehide",dispose,{once:true});canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();dispose();status.textContent="Graphics context lost. Reopen the private preview.";});
}catch(e){status.textContent="Verified Three.js runtime or WebGL unavailable.";console.error(e);}
`;
export function buildThreeGameView(raw:unknown){
 const p=parseGameProject(raw);if(p.version!==2||p.spec.engine!=="three-js")throw Error("Select version 2 Three.js game");
 const rt=threeRuntime();if(!rt)throw Error("Verified local Three.js runtime unavailable");
 const data=JSON.stringify({title:p.game.title,rows:p.game.levels[0].map}).replace(/</g,"\\u003c");
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SKLUBOT 3D game</title><style>*{box-sizing:border-box}body{margin:0;background:#111b26;color:#f5f7fa;font:16px system-ui}main{max-width:1000px;margin:auto;padding:16px}canvas{width:100%;height:clamp(280px,62vw,560px);display:block;border-radius:12px;background:#122232}nav{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}button{font:inherit;min-height:44px;padding:8px 14px;background:#344c60;color:white;border:1px solid #8796a7;border-radius:6px}</style><main><h1 id="title"></h1><p id="status" role="status">Loading verified runtime</p><canvas aria-label="3D exploration game"></canvas><nav><button data-move="left">Left</button><button data-move="up">Up</button><button data-move="down">Down</button><button data-move="right">Right</button><button id="reset">Restart</button></nav><p>Private 3D grid exploration. No continuous physics or combat in this preview.</p></main><script id="game-data" type="application/json">'+data+'</script><script src="'+rt.url+'" integrity="'+rt.integrity+'" crossorigin="anonymous"></script><script>'+script+'</script></html>';
 return {html,digest:projectDigest(p),browserVerified:false,physicsVerified:false};
}
