// Shared, deterministic surface function for body, face and accessory anchors.
export const SHAPES=Object.freeze(['cloud','pebble','drop','star','seed','heart','cube','ghost','nova','flame','orbit','ripple']);
export const SHAPE_LABELS=Object.freeze({cloud:'Nuage organique',pebble:'Galet',drop:'Goutte',star:'Étoile douce',seed:'Graine',heart:'Cœur',cube:'Cube arrondi',ghost:'Fantôme',nova:'Nova sculpté',flame:'Flamme douce',orbit:'Orbite',ripple:'Ondulation sculptée'});
export const DEFAULT_FORM=Object.freeze({lobes:6,softness:.5,width:1,height:1,depth:1});
function calculate(x,y,z,t,wave,shape,form,out){
 const angle=Math.atan2(y,x),ring=Math.max(0,1-z*z),s=.5+form.softness;
 let r=1,sy=1;
 if(shape==='cloud')r+=.085*s*Math.cos(form.lobes*angle)*ring*ring+.028*Math.sin(3*y+4*x);
 if(shape==='star')r+=.16*s*Math.cos(5*angle-Math.PI/2)*ring*ring;
 if(shape==='drop'){r+=.14*y+.06*y*y;sy=1.13;}
 if(shape==='pebble')r+=.035*Math.cos(3*angle)*ring;
 if(shape==='seed'){r+=.09*Math.sin(2*angle)*ring;sy=1.15;}
 if(shape==='heart')r+=ring*ring*(.08*Math.sin(angle)-.11*Math.cos(2*(angle-Math.PI/2))+.055*Math.sin(3*angle));
 if(shape==='cube'){const power=4+4*(1-form.softness);r=1/Math.pow(Math.abs(x)**power+Math.abs(y)**power+Math.abs(z)**power,1/power);r*=.89;}
 // Unequal spherical lobes join without a polar seam; a calm centre holds the eyes.
 if(shape==='nova')r=.90+s*(
  .24*Math.exp(10*(.985*x+.174*y-1))+
  .22*Math.exp(10*(.259*x+.966*y-1))+
  .28*Math.exp(10*(-.819*x+.574*y-1))+
  .23*Math.exp(10*(-.819*x-.574*y-1))+
  .27*Math.exp(10*(.342*x-.940*y-1)));
 if(shape==='flame'){r+=ring*(.13*y+.065*Math.sin(3*angle-.3));sy=1.12;}
 if(shape==='orbit'){r+=.07*Math.cos(2*angle)*ring;sy=.94;}
 if(shape==='ripple')r+=.115*s*Math.cos(form.lobes*angle+.85*z)*ring*ring;
 if(shape==='ghost'){r+=Math.max(0,-y)*.10*s*Math.cos(form.lobes*angle)*ring;sy=1.04;}
 r+=wave*(Math.sin(4*x+2*y+t*2)+.55*Math.cos(5*y-3*z-t*1.3));
 const taper=shape==='flame'?1-.19*Math.max(0,y):1;
 const px=(x*r*taper+(shape==='flame'?.15*Math.max(0,y)**2:0))*form.width,py=y*r*sy*form.height,pz=z*r*.82*form.depth;
 return out?out.set(px,py,pz):[px,py,pz];
}
// Write directly into a Three.Vector3 or compatible output, without new vector allocations.
export function surfacePoint(x,y,z,t=0,wave=0,shape='cloud',form=DEFAULT_FORM){return calculate(x,y,z,t,wave,shape,form,null);}
export function setSurface(out,dir,t,wave,shape,form){return calculate(dir.x,dir.y,dir.z,t,wave,shape,form,out);}
