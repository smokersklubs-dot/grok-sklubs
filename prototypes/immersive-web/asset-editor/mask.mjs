// Pure mask editing, coordinates in the oriented, normalized raster.
const MAX=8_000_000;
export function makeMask(width,height) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>MAX)throw new TypeError('Invalid mask dimensions');
  return new Uint8Array(width*height).fill(255);
}
export function paintMask(mask,width,height,from,to,radius,keep) {
  if(!(mask instanceof Uint8Array)||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>MAX||mask.length!==width*height||!Number.isFinite(radius)||radius<1||radius>128||typeof keep!=='boolean')throw new TypeError('Invalid brush');
  const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<width&&p.y>=0&&p.y<height;
  if(!valid(from)||!valid(to))throw new TypeError('Invalid brush coordinates');
  const dx=to.x-from.x,dy=to.y-from.y,len=dx*dx+dy*dy;
  const left=Math.max(0,Math.floor(Math.min(from.x,to.x)-radius)),right=Math.min(width-1,Math.ceil(Math.max(from.x,to.x)+radius));
  const top=Math.max(0,Math.floor(Math.min(from.y,to.y)-radius)),bottom=Math.min(height-1,Math.ceil(Math.max(from.y,to.y)+radius));
  for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
    const t=len?Math.max(0,Math.min(1,((x-from.x)*dx+(y-from.y)*dy)/len)):0;
    if((x-from.x-t*dx)**2+(y-from.y-t*dy)**2<=radius**2)mask[y*width+x]=keep?255:0;
  }
}
export function previewPixels(rgba,mask) {
  if(!(rgba instanceof Uint8ClampedArray)||!(mask instanceof Uint8Array)||rgba.length!==mask.length*4)throw new TypeError('Invalid pixel data');
  const out=new Uint8ClampedArray(rgba);
  for(let i=0;i<mask.length;i++)out[4*i+3]=Math.round(out[4*i+3]*mask[i]/255);
  return out;
}
