import {makeMask,paintMask,previewPixels} from './mask.mjs';
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d');
let mask=null,original=null,last=null,keep=false,cursor={x:0,y:0},serial=0;
const status=s=>$('status').textContent=s;
const toggle=enabled=>{for(const id of ['erase','restore','reset','source','mask','result'])$(id).disabled=!enabled;};
function draw(){if(!original)return;ctx.putImageData(new ImageData(previewPixels(original.data,mask),canvas.width,canvas.height),0,0);}
function choose(v){keep=v;$('erase').setAttribute('aria-pressed',String(!v));$('restore').setAttribute('aria-pressed',String(v));}
$('erase').onclick=()=>choose(false);$('restore').onclick=()=>choose(true);
$('file').onchange=async()=>{
  const ticket=++serial,f=$('file').files[0];if(!f)return;
  try{
    if(f.size>16*1024*1024||!['image/png','image/jpeg','image/webp'].includes(f.type))throw Error('Format ou taille refusés.');
    const image=await createImageBitmap(f,{imageOrientation:'from-image'});try{
      if(ticket!==serial)return;if(image.width*image.height>24_000_000||image.width>8192||image.height>8192)throw Error('Image trop grande.');
      const factor=Math.min(1,1024/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*factor));canvas.height=Math.max(1,Math.round(image.height*factor));
      ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      original=ctx.getImageData(0,0,canvas.width,canvas.height);mask=makeMask(canvas.width,canvas.height);cursor={x:0,y:0};last=null;toggle(true);status(canvas.width+' × '+canvas.height+' px — prête.');
    }finally{image.close();}
  }catch(e){if(ticket===serial)status(e.message);}
};
function point(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width-1,Math.floor((e.clientX-r.left)*canvas.width/r.width))),y:Math.max(0,Math.min(canvas.height-1,Math.floor((e.clientY-r.top)*canvas.height/r.height)))};}
function paint(a,b){paintMask(mask,canvas.width,canvas.height,a,b,Number($('radius').value),keep);cursor=b;draw();}
canvas.onpointerdown=e=>{if(!mask||last!==null)return;canvas.setPointerCapture(e.pointerId);last={id:e.pointerId,p:point(e)};paint(last.p,last.p);};
canvas.onpointermove=e=>{if(last?.id!==e.pointerId)return;const p=point(e);paint(last.p,p);last.p=p;};
const release=e=>{if(last?.id===e.pointerId)last=null;};
canvas.onpointerup=release;canvas.onpointercancel=release;canvas.onlostpointercapture=release;
canvas.onkeydown=e=>{if(!mask)return;const delta={ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowUp:[0,-5],ArrowDown:[0,5]}[e.key];if(delta){e.preventDefault();cursor={x:Math.max(0,Math.min(canvas.width-1,cursor.x+delta[0])),y:Math.max(0,Math.min(canvas.height-1,cursor.y+delta[1]))};status('Pinceau : '+cursor.x+', '+cursor.y);}else if(e.key===' '){e.preventDefault();paint(cursor,cursor);}};
$('reset').onclick=()=>{mask.fill(255);draw();status('Masque réinitialisé.');};
function save(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('mask').onclick=()=>save(new Blob([mask],{type:'application/octet-stream'}),'mask-'+canvas.width+'x'+canvas.height+'.bin');
$('result').onclick=()=>canvas.toBlob(b=>{if(b)save(b,'transparent.png');},'image/png');
$('source').onclick=()=>{const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;c.getContext('2d').putImageData(original,0,0);c.toBlob(b=>{if(b)save(b,'source-normalized.png');},'image/png');};
