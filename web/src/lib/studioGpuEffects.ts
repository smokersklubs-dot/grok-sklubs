/** CS04.3: optional, bounded WebGL2 backend for existing native color effects.
 * CPU remains canonical and default; explicit runtime opt-in, never project code.
 * Readback is validated before replacing the native canvas. */
export const gpuColorIds=["exposure","contrast","saturation","temperature"] as const;
export type GpuColorId=typeof gpuColorIds[number];
type Runtime={gl:WebGL2RenderingContext;program:WebGLProgram;texture:WebGLTexture;vao:WebGLVertexArrayObject;mode:WebGLUniformLocation;amount:WebGLUniformLocation;tint:WebGLUniformLocation};
let enabled=false, runtime:Runtime|null=null;
export function setStudioGpuEffectsEnabled(value:boolean){enabled=value===true;}
const vertex=`#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D image;uniform int mode;uniform float amount;uniform vec3 tint;
out vec4 color;
void main(){
 vec4 src=texelFetch(image,ivec2(gl_FragCoord.xy),0);
 if(src.a==0.0){color=src;return;}
 vec3 v=src.rgb*255.0;float light=dot(v,vec3(.2126,.7152,.0722));
 if(mode==0)v*=exp2(amount);
 else if(mode==1)v=(v-128.0)*(1.0+amount)+128.0;
 else if(mode==2)v=vec3(light)+(v-light)*(1.0+amount);
 else v+=(tint-128.0)*amount*.45;
 color=vec4(clamp(v/255.0,0.0,1.0),src.a);
}`;
function dispose(r:Runtime){const g=r.gl;g.deleteTexture(r.texture);g.deleteVertexArray(r.vao);g.deleteProgram(r.program);}
function init():Runtime|null{
 if(runtime&&!runtime.gl.isContextLost())return runtime;
 runtime=null;
 if(typeof document==="undefined")return null;
 const canvas=document.createElement("canvas");
 const gl=canvas.getContext("webgl2",{alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true,depth:false,stencil:false});
 if(!gl)return null;
 const shaders:WebGLShader[]=[];let program:WebGLProgram|null=null,texture:WebGLTexture|null=null,vao:WebGLVertexArrayObject|null=null;
 try{
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
   const shader=gl.createShader(type);if(!shader)throw Error("shader");shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error("compile");
  }
  program=gl.createProgram();if(!program)throw Error("program");for(const shader of shaders)gl.attachShader(program,shader);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("link");
  texture=gl.createTexture();vao=gl.createVertexArray();if(!texture||!vao)throw Error("resource");
  const mode=gl.getUniformLocation(program,"mode"),amount=gl.getUniformLocation(program,"amount"),tint=gl.getUniformLocation(program,"tint"),image=gl.getUniformLocation(program,"image");
  if(mode===null||amount===null||tint===null||image===null)throw Error("uniform");
  gl.useProgram(program);gl.uniform1i(image,0);
  runtime={gl,program,texture,vao,mode,amount,tint};
  return runtime;
 }catch{
  if(texture)gl.deleteTexture(texture);if(vao)gl.deleteVertexArray(vao);if(program)gl.deleteProgram(program);return null;
 }finally{for(const shader of shaders)gl.deleteShader(shader);}
}
export function tryGpuColorEffect(ctx:CanvasRenderingContext2D,id:string,w:number,h:number,amount:number,tint:readonly number[]):boolean{
 if(!enabled||!(gpuColorIds as readonly string[]).includes(id)||!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>8_294_400||!Number.isFinite(amount)||amount<0||amount>1||tint.length!==3||tint.some(v=>!Number.isFinite(v)||v<0||v>255))return false;
 let r:Runtime|null=null;
 try{
  r=init();if(!r)return false;const g=r.gl;
  if(w>g.getParameter(g.MAX_TEXTURE_SIZE)||h>g.getParameter(g.MAX_TEXTURE_SIZE))return false;
  const canvas=g.canvas as HTMLCanvasElement;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  if(g.drawingBufferWidth!==w||g.drawingBufferHeight!==h)return false;
  const original=ctx.getImageData(0,0,w,h),result=new Uint8Array(original.data.length);
  g.viewport(0,0,w,h);g.disable(g.BLEND);g.disable(g.DITHER);g.useProgram(r.program);g.bindVertexArray(r.vao);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,r.texture);
  g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.pixelStorei(g.PACK_ALIGNMENT,1);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
  g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,w,h,0,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(original.data.buffer,original.data.byteOffset,original.data.byteLength));
  g.uniform1i(r.mode,(gpuColorIds as readonly string[]).indexOf(id));g.uniform1f(r.amount,amount);g.uniform3f(r.tint,tint[0],tint[1],tint[2]);
  g.drawArrays(g.TRIANGLES,0,3);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,result);
  if(g.isContextLost()||g.getError()!==g.NO_ERROR)return false;
  for(let i=3;i<result.length;i+=4)if(result[i]!==original.data[i])return false;
  original.data.set(result);ctx.putImageData(original,0,0);return true;
 }catch{return false;}
}
export function resetStudioGpuEffects(){if(runtime){dispose(runtime);runtime=null;}enabled=false;}
