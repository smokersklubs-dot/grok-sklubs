// Local operator benchmark. Does not claim GPU performance when the renderer is software or unidentified.
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const cwd=fileURLToPath(new URL('.',import.meta.url)),base='http://127.0.0.1:4189',path=process.argv[2]??'hardware-benchmark.json';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4189','--strictPort'],{cwd,stdio:'ignore'});let browser;
try{
 let ready=false;for(let i=0;i<80;i++){if(server.exitCode!==null)throw Error('Preview exited');try{if((await fetch(base)).ok){ready=true;break;}}catch{}await delay(250);}if(!ready)throw Error('Preview unavailable');
 browser=await chromium.launch({headless:process.env.CM064_BENCH_HEADLESS==='1'});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),results=[];
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const profile of ['flat','relief-v1']){
  await page.goto(base+(profile==='flat'?'':'/?relief=1'));await page.locator('#status').filter({hasText:'Inventaire'}).waitFor({timeout:30000});
  const gpu=await page.locator('#view canvas').evaluate(c=>{const gl=c.getContext('webgl2');if(!gl)throw Error('WebGL2 unavailable');const ext=gl.getExtension('WEBGL_debug_renderer_info');return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,vendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,version:gl.getParameter(gl.VERSION)};});
  const hardware=!!gpu.renderer&&!/swiftshader|llvmpipe|softpipe|software|basic render|warp/i.test(gpu.renderer);
  if(process.env.CM064_EXPECT_GPU==='1'&&!hardware)throw Error('No identifiable hardware renderer: '+JSON.stringify(gpu));
  await page.getByText('Projet et personnage',{exact:true}).click();
  for(const quality of ['high','low']){
   await page.locator('#quality').selectOption(quality);await delay(1000);
   const times=await page.evaluate(()=>new Promise(resolve=>{const values=[];let last=null;const start=performance.now();function frame(now){if(last!==null)values.push(now-last);last=now;if(now-start<6000)requestAnimationFrame(frame);else resolve(values);}requestAnimationFrame(frame);}));
   if(times.length<10)throw Error('Insufficient frames');
   const sorted=[...times].sort((a,b)=>a-b),p=q=>sorted[Math.min(sorted.length-1,Math.floor(q*(sorted.length-1)))],mean=times.reduce((a,b)=>a+b,0)/times.length;
   results.push({profile,quality,gpu,hardwareRendererIdentified:hardware,frames:times.length,meanFrameMs:mean,medianMs:p(.5),p95Ms:p(.95),p99Ms:p(.99),meanFps:1000/mean});
  }
 }
 if(errors.length)throw Error(JSON.stringify(errors));const report={version:1,viewport:[1280,800],platform:process.platform,arch:process.arch,results,notes:'Measured rAF frame intervals in Chromium; not GPU utilization or isolated GPU execution time. Hardware classification uses reported renderer and is not an attestation.'};
 await writeFile(path,JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify(report));
}finally{await browser?.close();server.kill();}
