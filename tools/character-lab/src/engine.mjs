// Renderer-independent living engine. Time is in seconds; no model/network dependency.
export const STATES = ['idle','listening','thinking','speaking','searching','coding','working','waiting','success','error','sleeping','interrupted'];
export const PERSONALITIES = {
  curious:{energy:.65,attention:.85,expressivity:.72},
  calm:{energy:.28,attention:.75,expressivity:.42},
  energetic:{energy:.88,attention:.82,expressivity:.94}
};
export const clamp=(n,min=0,max=1)=>Math.min(max,Math.max(min,Number.isFinite(n)?n:min));
const poses={
 idle:[.01,0,1],listening:[.045,.04,1.08],thinking:[.02,-.13,.91],
 speaking:[.03,0,1],searching:[.015,-.09,.92],coding:[.01,.07,.87],
 working:[.03,0,.95],waiting:[-.03,.12,.87],success:[.14,0,1.1],
 error:[-.12,-.10,.77],sleeping:[-.07,.10,.03],interrupted:[-.06,.04,1.04]
};
export class LivingEngine {
 constructor(random=Math.random){
  this.random=random;this.state='idle';this.personality='curious';this.time=0;
  this.audio=0;this.targetAudio=0;this.gaze=[0,0];this.targetGaze=[0,0];
  this.stretch=0;this.velocity=0;this.tilt=0;this.eyeOpen=1;
  this.blink=0;this.nextBlink=2+random()*3;this.touchImpulse=0;
  this.pointerActive=false;this.ambientGaze=[0,0];this.nextGlance=1.5+random()*2;this.breathPhase=random()*Math.PI*2;
 }
 setState(state){if(!STATES.includes(state))throw new Error('Unknown state: '+state);
  if(state===this.state)return;
  this.state=state;if(state==='success')this.impulse(.65);
  if(state!=='speaking')this.targetAudio=0;
 }
 setPersonality(p){if(!Object.hasOwn(PERSONALITIES,p))throw new Error('Unknown personality');this.personality=p;}
 setAudio(level){this.targetAudio=clamp(level);}
 setGaze(x,y){this.pointerActive=true;this.targetGaze=[clamp(x,-1,1),clamp(y,-1,1)];}
 clearGaze(){this.pointerActive=false;this.targetGaze=[0,0];}
 impulse(amount=.7){this.velocity-=clamp(amount)*2.8;this.touchImpulse=clamp(amount);}
 step(dt,{reducedMotion=false,stiffness=80,damping=12,energy=1,blinkEnabled=true,ambientEnabled=true}={}){
  dt=clamp(dt,0,.05);this.time+=dt;
  const p=PERSONALITIES[this.personality], pose=poses[this.state];
  const e=clamp(energy)*p.energy;
  if(reducedMotion){
   // Reduced motion is a static expression, not a low-speed animation.
   this.audio=0;this.stretch=0;this.velocity=0;this.tilt=0;this.gaze=[0,0];this.ambientGaze=[0,0];this.nextGlance=this.time+2;this.blink=0;this.eyeOpen=pose[2];this.touchImpulse=0;this.nextBlink=this.time+2+this.random()*4;
   return {time:this.time,scale:[1,1,1],tilt:0,gaze:[0,0],eyeOpen:Math.max(.025,this.eyeOpen),audio:0,wave:0,touch:0};
  }
  const speech=this.state==='speaking'?this.targetAudio:0;
  const smooth=(x,y,k)=>x+(y-x)*(1-Math.exp(-k*dt));
  this.audio=smooth(this.audio,speech,speech>this.audio?22:12);
  const breath=(.78*Math.sin(this.time*(1.1+e)+this.breathPhase)+.22*Math.sin(this.time*.49+this.breathPhase*1.7))*e*.027;
  const target=pose[0]+breath+this.audio*.13;
  // Bounded semi-implicit integration with small substeps, independent of frame rate.
  const steps=Math.max(1,Math.ceil(dt*120)),h=dt/steps;
  for(let i=0;i<steps;i++){
   this.velocity+=(clamp(stiffness,20,150)*(target-this.stretch)-clamp(damping,3,28)*this.velocity)*h;
   this.stretch=clamp(this.stretch+this.velocity*h,-.28,.32);
  }
  // Autonomous glances are small, irregular and subordinate to the pointer and activity.
  const canGlance=ambientEnabled&&['idle','listening','waiting','thinking'].includes(this.state);
  if(canGlance&&this.time>=this.nextGlance){
   this.ambientGaze=this.random()<.30?[0,0]:[(this.random()-.5)*.8,(this.random()-.5)*.44];
   this.nextGlance=this.time+1.6+this.random()*3.2;
  }
  if(!canGlance)this.ambientGaze=[0,0];
  const targetGaze=this.pointerActive?this.targetGaze:this.ambientGaze;
  this.tilt=smooth(this.tilt,pose[1]+targetGaze[0]*.10,7);
  this.gaze=this.gaze.map((x,i)=>smooth(x,targetGaze[i]*p.attention,11));
  if(!blinkEnabled){this.blink=0;this.nextBlink=this.time+2;}else if(this.time>=this.nextBlink){this.blink=.16;this.nextBlink=this.time+2+this.random()*4;}
  this.blink=Math.max(0,this.blink-dt);
  const blinkShape=this.blink>0?Math.sin(Math.PI*this.blink/.16):0;
  this.eyeOpen=smooth(this.eyeOpen,pose[2]*(1-.96*blinkShape),30);
  this.touchImpulse=smooth(this.touchImpulse,0,6);
  const sy=1+this.stretch;
  return {time:this.time,scale:[1/Math.sqrt(sy),sy,1/Math.sqrt(sy)],tilt:this.tilt,
   gaze:[...this.gaze],eyeOpen:Math.max(.025,this.eyeOpen),audio:this.audio,
   wave:reducedMotion?0:(.012+e*.024+this.audio*.035)*p.expressivity,
   touch:this.touchImpulse};
 }
}
export function rms(samples){if(!samples.length)return 0;let sum=0;for(const x of samples)sum+=x*x;return Math.sqrt(sum/samples.length);}
