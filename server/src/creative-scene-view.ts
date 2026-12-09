import {parseScene3D,scene3dDigest} from "./creative-scene3d.js";
import {primitiveGeometry} from "./creative-glb.js";
const script=String.raw`
const data=JSON.parse(document.getElementById("scene-data").textContent),s=data.scene;
const canvas=document.getElementById("view"),status=document.getElementById("status"),az=document.getElementById("az"),el=document.getElementById("el"),zoom=document.getElementById("zoom"),time=document.getElementById("time"),play=document.getElementById("play");
document.getElementById("title").textContent=s.title;
function softwarePreview(){
 const ctx=canvas.getContext("2d");
 const triangles=s.objects.reduce((n,o)=>n+data.geometry[o.shape].i.length/3,0);
 if(!ctx||triangles>12000){status.textContent="Interactive graphics unavailable or scene too large for software preview. Use GLB.";for(const e of [az,el,zoom,time,play,document.getElementById("reset")])e.disabled=true;return;}
 const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
for(const o of s.objects){const r=Math.hypot(...o.scale)/2,track=s.animation?.tracks.find(t=>t.object===o.id);for(const p of [o.position,...(track?.keys.map(k=>k.position)||[])])for(let i=0;i<3;i++){low[i]=Math.min(low[i],p[i]-r);high[i]=Math.max(high[i],p[i]+r);}}
const center=low.map((v,i)=>(v+high[i])/2),radius=Math.max(.1,Math.hypot(...high.map((v,i)=>v-low[i]))/2);
function position(o,t){const keys=s.animation?.tracks.find(x=>x.object===o.id)?.keys;if(!keys)return o.position;const k=keys.findIndex(x=>x.time>=t);if(k<=0)return k===0?keys[0].position:keys[keys.length-1].position;const a=keys[k-1],b=keys[k],f=(t-a.time)/(b.time-a.time);return a.position.map((v,i)=>v+(b.position[i]-v)*f);}
function matrix(v){const [x,y,z]=v.map(a=>a*Math.PI/360),a=Math.sin(x),b=Math.cos(x),c=Math.sin(y),d=Math.cos(y),e=Math.sin(z),f=Math.cos(z),qx=a*d*f-b*c*e,qy=b*c*f+a*d*e,qz=b*d*e-a*c*f,qw=b*d*f+a*c*e;return [1-2*(qy*qy+qz*qz),2*(qx*qy+qz*qw),2*(qx*qz-qy*qw),2*(qx*qy-qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz+qx*qw),2*(qx*qz+qy*qw),2*(qy*qz-qx*qw),1-2*(qx*qx+qy*qy)];}

 function draw(){
  const w=Math.min(1200,Math.max(1,Math.round(canvas.clientWidth))),h=Math.min(800,Math.max(1,Math.round(canvas.clientHeight)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  ctx.fillStyle="#181b22";ctx.fillRect(0,0,w,h);
  const a=Number(az.value)*Math.PI/180,b=Number(el.value)*Math.PI/180,toward=[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)],right=[Math.cos(a),0,-Math.sin(a)],up=[-Math.sin(a)*Math.sin(b),Math.cos(b),-Math.cos(a)*Math.sin(b)],factor=Math.min(w,h)/2/(radius*1.15)*Number(zoom.value);
  const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0),faces=[];
  for(const o of s.objects){
   const g=data.geometry[o.shape],m=matrix(o.rotation),pos=position(o,Number(time.value)),color=s.materials.find(x=>x.id===o.material).color,rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
   const rotate=v=>[m[0]*v[0]+m[3]*v[1]+m[6]*v[2],m[1]*v[0]+m[4]*v[1]+m[7]*v[2],m[2]*v[0]+m[5]*v[1]+m[8]*v[2]];
   const points=[],normals=[];
   for(let i=0;i<g.p.length;i+=3){const v=rotate(g.p.slice(i,i+3).map((x,j)=>x*o.scale[j])).map((x,j)=>x+pos[j]-center[j]);points.push([w/2+dot(v,right)*factor,h/2-dot(v,up)*factor,dot(v,toward)]);const n=rotate(g.n.slice(i,i+3).map((x,j)=>x/o.scale[j])),len=Math.hypot(...n);normals.push(n.map(x=>x/len));}
   for(let i=0;i<g.i.length;i+=3){const ids=g.i.slice(i,i+3),p=ids.map(j=>points[j]),cross=(p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]);if(cross>=0)continue;const n=[0,1,2].map(j=>ids.reduce((sum,k)=>sum+normals[k][j],0)/3),len=Math.hypot(...n)||1,u=n.map(x=>x/len),light=.32+.58*Math.max(0,dot(u,[-.48,.72,.56]))+.1*Math.max(0,dot(u,toward));faces.push({p,z:p.reduce((sum,x)=>sum+x[2],0)/3,color:"rgb("+rgb.map(x=>Math.min(255,Math.round(x*light))).join(",")+")"});}
  }
  faces.sort((a,b)=>a.z-b.z);
  for(const f of faces){ctx.fillStyle=f.color;ctx.beginPath();ctx.moveTo(f.p[0][0],f.p[0][1]);ctx.lineTo(f.p[1][0],f.p[1][1]);ctx.lineTo(f.p[2][0],f.p[2][1]);ctx.closePath();ctx.fill();}
  status.textContent=s.objects.length+" objects · "+Number(time.value).toFixed(2)+" s · software geometry preview (approximate depth sorting)";
 }
 time.max=s.animation?.duration||0;time.disabled=!s.animation;play.disabled=!s.animation;
let timer=null,last=0;
function stop(){if(timer!==null)clearInterval(timer);timer=null;play.textContent="Play";}
play.addEventListener("click",()=>{if(timer!==null){stop();return;}if(!s.animation)return;last=performance.now();play.textContent="Pause";timer=setInterval(()=>{const now=performance.now();time.value=String((Number(time.value)+(now-last)/1000)%s.animation.duration);last=now;draw();},33);});
for(const e of [az,el,zoom,time])e.addEventListener("input",()=>{stop();draw();});
document.getElementById("reset").addEventListener("click",()=>{stop();az.value="35";el.value="20";zoom.value="1";time.value="0";draw();});
document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});window.addEventListener("pagehide",stop);
new ResizeObserver(draw).observe(canvas);draw();
}
const gl=canvas.getContext("webgl2",{antialias:true,alpha:false});
if(!gl){softwarePreview();}else{
try{
const vs="#version 300 es\nprecision highp float; in vec3 p; in vec3 n; uniform vec3 pos,scale,center,right,up,toward; uniform mat3 rot; uniform float halfY,aspect,radius; out vec3 norm; void main(){vec3 v=rot*(p*scale)+pos-center; norm=normalize(rot*(n/scale)); gl_Position=vec4(dot(v,right)/(halfY*aspect),dot(v,up)/halfY,-dot(v,toward)/(radius*2.0),1.0);}";
const fs="#version 300 es\nprecision highp float; in vec3 norm; uniform vec3 color,toward; out vec4 pixel; void main(){float light=.32+.58*max(0.,dot(normalize(norm),normalize(vec3(-.6,.9,.7))))+.1*max(0.,dot(normalize(norm),toward));pixel=vec4(color*light,1.);}";
function shader(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error("Shader compilation");return sh;}
const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("Shader link");
gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);
const loc={};for(const k of ["pos","scale","center","right","up","toward","rot","halfY","aspect","radius","color"])loc[k]=gl.getUniformLocation(program,k);
const meshes={};for(const [kind,g] of Object.entries(data.geometry)){
 const vao=gl.createVertexArray();gl.bindVertexArray(vao);
 for(const [key,arr] of [["p",g.p],["n",g.n]]){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.STATIC_DRAW);const a=gl.getAttribLocation(program,key);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,0,0);}
 const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(g.i),gl.STATIC_DRAW);meshes[kind]={vao,count:g.i.length};
}
const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
for(const o of s.objects){const r=Math.hypot(...o.scale)/2,track=s.animation?.tracks.find(t=>t.object===o.id);for(const p of [o.position,...(track?.keys.map(k=>k.position)||[])])for(let i=0;i<3;i++){low[i]=Math.min(low[i],p[i]-r);high[i]=Math.max(high[i],p[i]+r);}}
const center=low.map((v,i)=>(v+high[i])/2),radius=Math.max(.1,Math.hypot(...high.map((v,i)=>v-low[i]))/2);
function position(o,t){const keys=s.animation?.tracks.find(x=>x.object===o.id)?.keys;if(!keys)return o.position;const k=keys.findIndex(x=>x.time>=t);if(k<=0)return k===0?keys[0].position:keys[keys.length-1].position;const a=keys[k-1],b=keys[k],f=(t-a.time)/(b.time-a.time);return a.position.map((v,i)=>v+(b.position[i]-v)*f);}
function matrix(v){const [x,y,z]=v.map(a=>a*Math.PI/360),a=Math.sin(x),b=Math.cos(x),c=Math.sin(y),d=Math.cos(y),e=Math.sin(z),f=Math.cos(z),qx=a*d*f-b*c*e,qy=b*c*f+a*d*e,qz=b*d*e-a*c*f,qw=b*d*f+a*c*e;return [1-2*(qy*qy+qz*qz),2*(qx*qy+qz*qw),2*(qx*qz-qy*qw),2*(qx*qy-qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz+qx*qw),2*(qx*qz+qy*qw),2*(qy*qz-qx*qw),1-2*(qx*qx+qy*qy)];}
function draw(){
 const w=Math.min(1600,Math.max(1,Math.round(canvas.clientWidth*1.5))),h=Math.min(1200,Math.max(1,Math.round(canvas.clientHeight*1.5)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 gl.viewport(0,0,w,h);gl.clearColor(.095,.105,.13,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 const a=Number(az.value)*Math.PI/180,b=Number(el.value)*Math.PI/180,toward=[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)],right=[Math.cos(a),0,-Math.sin(a)],up=[-Math.sin(a)*Math.sin(b),Math.cos(b),-Math.cos(a)*Math.sin(b)],aspect=w/h;
 const vec=(k,v)=>gl.uniform3fv(loc[k],v);
 vec("center",center);vec("toward",toward);vec("right",right);vec("up",up);gl.uniform1f(loc.aspect,aspect);gl.uniform1f(loc.radius,radius);gl.uniform1f(loc.halfY,radius*1.15/Math.min(1,aspect)/Number(zoom.value));
 for(const o of s.objects){const m=s.materials.find(x=>x.id===o.material),g=meshes[o.shape];vec("pos",position(o,Number(time.value)));vec("scale",o.scale);vec("color",[1,3,5].map(i=>parseInt(m.color.slice(i,i+2),16)/255));gl.uniformMatrix3fv(loc.rot,false,matrix(o.rotation));gl.bindVertexArray(g.vao);gl.drawElements(gl.TRIANGLES,g.count,gl.UNSIGNED_INT,0);}
 status.textContent=s.objects.length+" objects · "+Number(time.value).toFixed(2)+" s · WebGL geometry preview";
}
time.max=s.animation?.duration||0;time.disabled=!s.animation;play.disabled=!s.animation;
let timer=null,last=0;
function stop(){if(timer!==null)clearInterval(timer);timer=null;play.textContent="Play";}
play.addEventListener("click",()=>{if(timer!==null){stop();return;}if(!s.animation)return;last=performance.now();play.textContent="Pause";timer=setInterval(()=>{const now=performance.now();time.value=String((Number(time.value)+(now-last)/1000)%s.animation.duration);last=now;draw();},33);});
for(const e of [az,el,zoom,time])e.addEventListener("input",()=>{stop();draw();});
document.getElementById("reset").addEventListener("click",()=>{stop();az.value="35";el.value="20";zoom.value="1";time.value="0";draw();});
document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});window.addEventListener("pagehide",stop);canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();stop();status.textContent="Graphics context lost. Reopen this preview."});
new ResizeObserver(draw).observe(canvas);draw();
}catch(e){status.textContent="3D preview could not initialize. Use the exported GLB.";console.error(e);}}
`;
export function buildSceneViewer(raw:unknown){
 const s=parseScene3D(raw),geometry=Object.fromEntries([...new Set(s.objects.map(o=>o.shape))].map(k=>[k,primitiveGeometry(k)]));
 const data=JSON.stringify({scene:s,geometry}).replace(/</g,"\\u003c");
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>3D scene preview</title><style>*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#20242c;font:15px system-ui}main{max-width:1050px;margin:auto;padding:16px}h1{font-size:clamp(22px,4vw,36px);margin:8px 0 16px}canvas{display:block;width:100%;height:clamp(240px,52vw,520px);border-radius:16px;background:#181b22}.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:16px 0}label{display:grid;gap:4px}input{width:100%}button{font:inherit;padding:12px 18px;border:1px solid #9ba4b2;border-radius:8px;background:white;color:#20242c}small{color:#4b5563}</style><main><small>CREATIVE STUDIO / 3D</small><h1 id="title"></h1><canvas id="view" aria-label="Interactive 3D geometry"></canvas><div class="controls"><label>Azimuth<input id="az" type="range" min="-180" max="180" value="35"></label><label>Elevation<input id="el" type="range" min="-80" max="80" value="20"></label><label>Zoom<input id="zoom" type="range" min=".5" max="2" step=".05" value="1"></label><label>Time<input id="time" type="range" min="0" max="0" step=".01" value="0"></label></div><button id="play">Play</button> <button id="reset">Reset camera</button><p id="status" role="status">Initializing preview</p><small>Local geometry preview, simplified lighting and optional software fallback; not a PBR render or Blender output.</small></main><script id="scene-data" type="application/json">'+data+'</script><script>'+script+'</script></html>';
 if(Buffer.byteLength(html)>250000)throw Error("Scene preview size limit");
 return {html,digest:scene3dDigest(s)};
}
