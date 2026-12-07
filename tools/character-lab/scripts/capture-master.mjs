import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

// Reproducible captures of the actual WebGL studio, with no external assets.
// The short video records the canvas in real time; it is not an FPS benchmark.
const root=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(process.argv[2]??join(root,'artifacts/master'));
await mkdir(output,{recursive:true});
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});
let browser;
try{
 await server.listen();
 browser=await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),
  headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
 });
 const page=await browser.newPage({viewport:{width:1280,height:850},deviceScaleFactor:1.5,reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.resolvedUrls.local[0]);
 await page.locator('#collection').selectOption('nova');await page.locator('#apply-collection').click();
 await page.locator('#viewport[data-rendered-shape="nova"]').waitFor();
 const viewport=page.locator('#viewport');
 for(const theme of ['dark','light']){
  await page.locator('#stage-theme').selectOption(theme);
  for(const angle of ['front','quarter','profile','back']){
   await page.locator('#view-angle').selectOption(angle);
   await page.waitForFunction(({theme,angle})=>{
    const data=document.getElementById('viewport').dataset;
    return data.reviewTheme===theme&&data.reviewAngle===angle;
   },{theme,angle});
   await viewport.screenshot({path:join(output,`nova-${theme}-${angle}.png`)});
  }
 }
 const stillError=await page.locator('#error').textContent();if(stillError)errors.push(stillError);
 await page.close();
 // A separate DPR1 scene keeps software video capture modest; stills retain DPR1.5.
 const videoPage=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:1,reducedMotion:'no-preference'});
 videoPage.on('pageerror',error=>errors.push(error.message));
 await videoPage.goto(server.resolvedUrls.local[0]);
 await videoPage.locator('#collection').selectOption('nova');await videoPage.locator('#apply-collection').click();
 await videoPage.locator('#view-angle').selectOption('front');await videoPage.locator('#turntable').click();
 await videoPage.mouse.move(0,0);
 const recording=await videoPage.evaluate(async()=>{
  const canvas=document.querySelector('#viewport canvas'),stream=canvas.captureStream(30);
  const mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
  if(!mimeType)throw Error('WebM recording unavailable in this browser');
  const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2800000}),chunks=[];
  recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
  try{
   const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});
   recorder.start();await new Promise(resolve=>setTimeout(resolve,10000));recorder.stop();await stopped;
   const bytes=new Uint8Array(await new Blob(chunks,{type:mimeType}).arrayBuffer());
   let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
   return {base64:btoa(binary),mimeType};
  }finally{if(recorder.state!=='inactive')recorder.stop();for(const track of stream.getTracks())track.stop();}
 });
 await writeFile(join(output,'nova-motion.webm'),Buffer.from(recording.base64,'base64'));
 const error=await videoPage.locator('#error').textContent();if(error)errors.push(error);
 if(errors.length)throw Error(errors.join('\n'));
 await writeFile(join(output,'capture.json'),JSON.stringify({browser:browser.version(),stills:{viewport:{width:1280,height:850},deviceScaleFactor:1.5,motion:'system reduced motion'},video:{viewport:{width:960,height:640},deviceScaleFactor:1,description:'10 seconds of actual canvas motion; no audio or model; not a device performance benchmark'},errors},null,2));
 console.log(`Captured NOVA in ${output}`);
}finally{await browser?.close();await server.close();}
