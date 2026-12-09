import {validateScene} from '../scene.mjs';

export const ASSETS = Object.freeze(['assets/far.svg','assets/mid.svg','assets/near.svg']);
const allowed = new Set(ASSETS);
export function checked(input) {
  const scene = validateScene(input);
  if (scene.canvas.width / scene.canvas.height < .25 || scene.canvas.width / scene.canvas.height > 4) throw new TypeError("Unsupported preview aspect ratio");
  if (scene.layers.some(l => !allowed.has(l.asset))) throw new TypeError('Unknown asset');
  return scene;
}
export function initialScene() {
  return checked({version:1,id:'horizon',canvas:{width:1440,height:900},layers:ASSETS.map((asset,i)=>({id:['far','mid','near'][i],asset,z:i,opacity:1,anchor:{x:.5,y:.5},travel:{x:0,y:[.03,.08,.16][i]}}))});
}
export function editLayer(scene,id,patch) {
  if (!scene.layers.some(l=>l.id===id)) throw new TypeError('Unknown layer');
  const keys=Object.keys(patch);
  if (keys.some(k=>!['opacity','anchor','travel'].includes(k))) throw new TypeError('Unknown field');
  return checked({...scene,layers:scene.layers.map(l=>l.id===id?{...l,...patch}:l)});
}
export function reorder(scene,id,step) {
  if (step!==1&&step!==-1) throw new TypeError('Invalid direction');
  const layers=scene.layers.slice(),i=layers.findIndex(l=>l.id===id),j=i+step;
  if(i<0) throw new TypeError('Unknown layer');
  if(j<0||j>=layers.length) return scene;
  [layers[i],layers[j]]=[layers[j],layers[i]];
  return checked({...scene,layers:layers.map((l,z)=>({...l,z}))});
}
export function history(initial) {
  let present=checked(initial),past=[],future=[];
  return {
    get scene(){return structuredClone(present);},
    get canUndo(){return past.length>0;},get canRedo(){return future.length>0;},
    commit(next){const value=checked(next);if(JSON.stringify(value)===JSON.stringify(present))return false;
      past.push(present);if(past.length>50)past.shift();present=value;future=[];return true;},
    undo(){if(past.length){future.push(present);present=past.pop();}return this.scene;},
    redo(){if(future.length){past.push(present);present=future.pop();}return this.scene;}
  };
}
export function parseScene(text) {
  if(typeof text!=='string'||text.length>100000)throw new TypeError('Scene too large');
  return checked(JSON.parse(text));
}
export function endpoint(x,y,width,height) {
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0)throw new TypeError('Invalid geometry');
  const clamp=n=>Math.max(-1,Math.min(1,n));
  return {x:clamp(x/width),y:clamp(y/height)};
}
