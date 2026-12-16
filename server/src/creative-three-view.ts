import {prepareProduction3D} from "./creative-production3d.js";
import {cameraFrameTable} from "./creative-camera-timeline.js";
import {inspectCreativeGLB} from "./creative-glb-inspect.js";
import {runtimeFile,runtimeManifest} from "./runtimelibs.js";
const key="three@0.180.0";
export function threeRuntime(){const e=runtimeManifest()[key];return e&&e.file==="creative-three.min.js"&&runtimeFile(key,e.file)?{url:"/runtime/"+key+"/"+e.file,integrity:e.integrity}:null;}
export async function buildThreeView(bytes:Buffer,production?:unknown){
 const report=await inspectCreativeGLB(bytes),runtime=threeRuntime();
 if(!runtime)throw Error("Three.js runtime is not installed and verified on this server");
 if(bytes.length>600000)throw Error("Model too large for this inline artifact; use GLB download");
 const plan=production===undefined?null:prepareProduction3D(production,report);
 if(plan&&(plan.plan.rigTracks.length||plan.plan.faceTracks.length))throw Error("New bone/morph tracks require Blender qualification; preview existing asset clips separately");
 const cinematic=plan?{fps:plan.plan.fps,lights:plan.plan.lights,frames:cameraFrameTable(plan.plan.shots),labels:plan.plan.shots.map(s=>s.label)}:null;
 const cameraData=JSON.stringify(cinematic).replace(/</g,"\\u003c");
 const script=String.raw`
 const state=document.getElementById("status"),canvas=document.querySelector("canvas"),cine=JSON.parse(document.getElementById("camera-data").textContent);
 let cineTime=0;
 let renderer,controls,model,mixer,action,raf=0,playing=false,disposed=false;
 const timeline=document.getElementById("time"),play=document.getElementById("play"),clip=document.getElementById("clip");
 const dispose=()=>{disposed=true;cancelAnimationFrame(raf);controls?.dispose();model?.traverse(o=>{o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[]){for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose();}});renderer?.dispose();};
 window.addEventListener("pagehide",dispose,{once:true});
 (async()=>{try{
 const {THREE,OrbitControls,GLTFLoader}=globalThis.SKLUBOT_THREE;
 renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x171b23);
 const camera=new THREE.PerspectiveCamera(42,1,.001,10000);
 controls=new OrbitControls(camera,canvas);controls.enableDamping=false;
 if(cine){scene.add(new THREE.HemisphereLight(0xffffff,0x8995ae,.5));for(const p of cine.lights){const l=new THREE.SpotLight(p.color,Math.min(20,p.power/100),0,Math.PI/3,.5,1);l.position.fromArray(p.position);l.target.position.fromArray(p.target);scene.add(l,l.target);}}else{scene.add(new THREE.HemisphereLight(0xfff4e4,0x8995ae,2));for(const [x,y,z,p] of [[3,5,4,3],[-4,2,1,1.5],[1,3,-4,2.5]]){const l=new THREE.DirectionalLight(0xffffff,p);l.position.set(x,y,z);scene.add(l);}}
 const bytes=Uint8Array.from(atob(document.getElementById("model-data").textContent),c=>c.charCodeAt(0));
 const manager=new THREE.LoadingManager();manager.setURLModifier(url=>{if(url.startsWith("blob:")||url.startsWith("data:image/"))return url;throw Error("External GLB resources refused");});
 const gltf=await new GLTFLoader(manager).parseAsync(bytes.buffer,"");
 model=gltf.scene;if(disposed){dispose();return;}scene.add(model);
 const box=new THREE.Box3().setFromObject(model);if(box.isEmpty())throw Error("Empty model");const center=box.getCenter(new THREE.Vector3()),radius=Math.max(.01,box.getSize(new THREE.Vector3()).length()/2);
 function reset(){controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(1,.7,1.5).normalize().multiplyScalar(radius*3.5));camera.near=Math.max(.0001,radius/1000);camera.far=radius*100;camera.updateProjectionMatrix();controls.update();}
 function shotFrame(){const idx=Math.min(cine.frames.length-1,Math.max(0,Math.round(cineTime*cine.fps))),f=cine.frames[idx];camera.position.fromArray(f.position);camera.lookAt(new THREE.Vector3().fromArray(f.target));camera.setFocalLength(f.lens);document.getElementById("shot").textContent=cine.labels[f.shot]+" · "+f.lens+" mm · frame "+idx;}
 if(cine){controls.enabled=false;camera.near=.001;camera.far=10000;shotFrame();document.getElementById("reset").onclick=()=>{playing=false;cineTime=0;timeline.value="0";play.textContent="Play";shotFrame();};}else{reset();document.getElementById("reset").onclick=reset;}
 mixer=new THREE.AnimationMixer(model);
 gltf.animations.forEach((a,i)=>{const o=document.createElement("option");o.value=String(i);o.textContent=a.name||"Clip "+(i+1);clip.append(o);});
 function select(){mixer.stopAllAction();const a=gltf.animations[Number(clip.value)];if(!a){timeline.disabled=play.disabled=true;return;}timeline.disabled=play.disabled=false;action=mixer.clipAction(a);action.play();action.paused=true;timeline.max=String(a.duration);timeline.value="0";playing=false;play.textContent="Play";mixer.update(0);}
 clip.disabled=!gltf.animations.length;clip.onchange=select;if(cine){clip.disabled=true;timeline.disabled=play.disabled=false;timeline.max=String((cine.frames.length-1)/cine.fps);}else select();
 play.onclick=()=>{if(!action&&!cine)return;playing=!playing;if(action)action.paused=!playing;play.textContent=playing?"Pause":"Play";};
 timeline.oninput=()=>{if(cine){playing=false;cineTime=Number(timeline.value);play.textContent="Play";shotFrame();return;}if(!action)return;playing=false;action.paused=true;action.time=Number(timeline.value);mixer.update(0);play.textContent="Play";};
 document.addEventListener("visibilitychange",()=>{if(document.hidden){playing=false;if(action)action.paused=true;play.textContent="Play";}});
 let last=performance.now();let lastWidth=0,lastHeight=0;function frame(now){if(disposed)return;const w=Math.min(1600,Math.max(1,canvas.clientWidth)),h=Math.min(1000,Math.max(1,canvas.clientHeight));if(w!==lastWidth||h!==lastHeight){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();lastWidth=w;lastHeight=h;}if(cine&&playing){cineTime=Math.min(Number(timeline.max),cineTime+Math.min(.05,(now-last)/1000));timeline.value=String(cineTime);shotFrame();if(cineTime>=Number(timeline.max)){playing=false;play.textContent="Play";}}else if(playing&&action){mixer.update(Math.min(.05,(now-last)/1000));timeline.value=String(action.time);}last=now;if(!document.hidden){if(!cine)controls.update();renderer.render(scene,camera);}raf=requestAnimationFrame(frame);}raf=requestAnimationFrame(frame);
 canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();dispose();state.textContent="Graphics context lost. Reopen or download GLB.";});
 state.textContent=cine?"Three.js / WebGL2 · camera-only cinematic preview · approximate lighting · asset static":"Three.js / WebGL2 · "+gltf.animations.length+" animation clips";
 }catch(e){dispose();state.textContent="Three.js or WebGL2 unavailable, or model could not load. Use the GLB export or existing procedural fallback.";console.error(e);}})();
 `;
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Three.js studio</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#172033;font:15px system-ui}main{max-width:1100px;margin:auto;padding:16px}canvas{width:100%;height:clamp(280px,60vw,620px);display:block;background:#171b23;border-radius:12px;touch-action:none}nav{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:16px 0}button,select{font:inherit;padding:10px}label{flex:1;min-width:120px}input{width:100%}</style><main><h1>3D Studio</h1><canvas aria-label="Interactive GLB model"></canvas><nav><button id="reset">Reset camera</button><select id="clip" aria-label="Animation"></select><button id="play" disabled>Play</button><label>Timeline<input id="time" type="range" min="0" max="0" step=".01" value="0" disabled></label></nav><p id="shot"></p><p id="status" role="status">Loading verified runtime</p><p>Interactive PBR material preview. Not a Blender production render.</p></main><script id="camera-data" type="application/json">'+cameraData+'</script><script id="model-data" type="application/octet-stream">'+bytes.toString("base64")+'</script><script src="'+runtime.url+'" integrity="'+runtime.integrity+'" crossorigin="anonymous"></script><script>'+script+'</script></html>';
 if(Buffer.byteLength(html)>990000)throw Error("Preview exceeds portable HTML quota");
 return {html,report,cinematic:!!cinematic};
}
