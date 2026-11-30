/** Original abstract avatars: a deforming contour and two eyes. No external assets. */
export const BOTS = Object.freeze([
  { id:'onda', name:'Onda', color:'#B8A0FA', description:'Une forme oblique, souple et attentive.' },
  { id:'pico', name:'Pico', color:'#FF8175', description:'Trois courbes généreuses, un élan vif.' },
  { id:'milo', name:'Milo', color:'#76CDED', description:'Un coussin arrondi, calme et précis.' },
  { id:'nima', name:'Nima', color:'#A8D97D', description:'Une courbe asymétrique, légère et curieuse.' }
]);

export const STATES = Object.freeze([
  { id:'idle', label:'Repos', description:'La forme respire et le regard reste disponible.' },
  { id:'curious', label:'Curieux', description:'Les yeux s’orientent, le contour vient doucement à leur rencontre.' },
  { id:'focused', label:'Concentré', description:'Le mouvement se resserre et le regard devient plus posé.' },
  { id:'joyful', label:'Joyeux', description:'Une impulsion souple et deux yeux souriants.' }
]);

const TAU=Math.PI*2;
const INK='#252238';
const COUNT=16;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const lerp=(a,b,t)=>a+(b-a)*t;
const safeText=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const round=n=>Number(n.toFixed(3));
const botFor=id=>BOTS.find(bot=>bot.id===id)||BOTS[0];
const stateFor=id=>STATES.find(state=>state.id===id)||STATES[0];
const profileFor=id=>({idle:{wave:.8,focus:0,curious:0,smile:0},curious:{wave:1.2,focus:0,curious:1,smile:0},focused:{wave:.32,focus:1,curious:0,smile:0},joyful:{wave:.9,focus:0,curious:0,smile:1}}[id]||{wave:.8,focus:0,curious:0,smile:0});

function smoothPath(points) {
  const n=points.length;
  let d='M'+round(points[0][0])+' '+round(points[0][1]);
  for(let i=0;i<n;i++) {
    const p0=points[(i-1+n)%n],p1=points[i],p2=points[(i+1)%n],p3=points[(i+2)%n];
    d+='C'+round(p1[0]+(p2[0]-p0[0])/6)+' '+round(p1[1]+(p2[1]-p0[1])/6)+' '+round(p2[0]-(p3[0]-p1[0])/6)+' '+round(p2[1]-(p3[1]-p1[1])/6)+' '+round(p2[0])+' '+round(p2[1]);
  }
  return d+'Z';
}

function basePoint(id,theta) {
  const c=Math.cos(theta),s=Math.sin(theta);
  if(id==='pico') {
    const r=1+.115*Math.cos(3*(theta+Math.PI/2));
    return [79*c*r,76*s*r];
  }
  if(id==='milo') return [72*Math.sign(c)*Math.pow(Math.abs(c),.62),72*Math.sign(s)*Math.pow(Math.abs(s),.62)];
  if(id==='nima') {
    const a=Math.atan2(Math.sin(theta+2.35),Math.cos(theta+2.35));
    const r=1-.23*Math.exp(-a*a/.35)+.055*Math.cos(theta-.4);
    return [87*c*r,69*s*r];
  }
  const r=1+.045*Math.cos(theta-.7)-.035*Math.cos(3*theta+.5);
  const x=71*c*r,y=83*s*r,angle=-.17;
  return [x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)];
}

function eyePath(x,y,width,height,smile,rotation=0) {
  const points=[];
  for(let i=0;i<16;i++) {
    const a=i/16*TAU,px=width*Math.cos(a),py=height*Math.sin(a)-smile*8*(1-Math.pow(Math.cos(a),2));
    points.push([x+px*Math.cos(rotation)-py*Math.sin(rotation),y+px*Math.sin(rotation)+py*Math.cos(rotation)]);
  }
  return smoothPath(points);
}

function frameGeometry(bot,{time=0,phase=0,intensity=.65,wave=.8,focus=0,curious=0,smile=0,gazeX=0,gazeY=0,compression=0,blink=1,still=false}={}) {
  const points=[];
  const energy=clamp(intensity,0,1);
  const waveSize=still?0:(1.7+energy*3.4)*wave;
  const lookAngle=Math.atan2(gazeY,gazeX),lookDistance=Math.min(1,Math.hypot(gazeX,gazeY));
  const squeeze=clamp(compression,-.12,.17)*(.45+.55*energy);
  const sx=1+squeeze*.68+focus*.025,sy=1-squeeze-focus*.04;
  const tilt=(gazeX*.022+Math.sin(time*1.07+phase)*.018*wave)*(still?0:1);
  const leanX=gazeX*(3+curious*2.4),leanY=gazeY*2.2+Math.min(0,squeeze)*44;
  for(let i=0;i<COUNT;i++) {
    const theta=-Math.PI/2+i/COUNT*TAU;
    let [x,y]=basePoint(bot.id,theta);
    const waveOffset=waveSize*(.7*Math.sin(theta*2-time*1.22+phase)+.3*Math.sin(theta*3+time*.83-phase));
    const attraction=(still?0:1)*lookDistance*(2.2+curious*3.2)*Math.cos(theta-lookAngle);
    const ripple=squeeze*18*Math.sin(theta*3-time*3.1+phase);
    x+=(waveOffset+attraction+ripple)*Math.cos(theta);
    y+=(waveOffset+attraction+ripple)*Math.sin(theta);
    x*=sx;y*=sy;
    points.push([120+leanX+x*Math.cos(tilt)-y*Math.sin(tilt),122+leanY+x*Math.sin(tilt)+y*Math.cos(tilt)]);
  }
  const faceX=120+leanX+gazeX*8.5;
  const faceY=121+leanY+gazeY*6.2-focus*2;
  const gap=22-focus*2;
  const open=clamp(blink,0,1);
  const h=lerp(15.8-focus*4.2,3.8,smile)*open+.5;
  const eyeWidth=lerp(7.9,10,smile);
  const left=eyePath(faceX-gap,faceY+1,eyeWidth,h*(1-curious*.12),smile,-.035+gazeX*.025);
  const right=eyePath(faceX+gap,faceY-2-curious*2,eyeWidth,h*(1+curious*.1),smile,.045+gazeX*.025);
  return {body:smoothPath(points),left,right};
}

function svgMarkup(bot,frame,{size=240,interactive=false,decorative=false,state='idle'}={}) {
  const px=clamp(Number(size)||240,16,1200);
  const access=decorative?'aria-hidden="true"':interactive?'role="button" tabindex="0" aria-label="Appuyer sur '+safeText(bot.name)+' et relâcher pour faire onduler sa forme" aria-keyshortcuts="Space Enter"':'role="img" aria-label="'+safeText(bot.name+' — '+stateFor(state).label)+'"';
  return '<svg xmlns="http://www.w3.org/2000/svg" class="fluid-avatar" viewBox="0 0 240 240" width="'+px+'" height="'+px+'" data-bot="'+bot.id+'" data-state="'+state+'" '+access+' style="display:block;max-width:100%;height:auto;overflow:visible;touch-action:pan-y;user-select:none">'+
    '<path class="fluid-body" fill="'+bot.color+'" d="'+frame.body+'"/>'+
    '<g class="fluid-eyes" fill="'+INK+'"><path class="fluid-eye-left" d="'+frame.left+'"/><path class="fluid-eye-right" d="'+frame.right+'"/></g></svg>';
}

export function renderStaticAvatar({id='onda',state='idle',size=128,decorative=true}={}) {
  const bot=botFor(id),status=stateFor(state);
  return svgMarkup(bot,frameGeometry(bot,{...profileFor(status.id),still:true}),{size,state:status.id,decorative});
}

/** Render a sampled frame with the same geometry used by the interactive controller. */
export function renderMotionFrame({id='onda',state='idle',size=240,time=0,intensity=.65,phase=0,gazeX=0,gazeY=0,compression=0,blink=1}={}) {
  const bot=botFor(id),status=stateFor(state);
  const frame=frameGeometry(bot,{...profileFor(status.id),time,phase,intensity,gazeX:clamp(gazeX,-1,1),gazeY:clamp(gazeY,-1,1),compression,blink});
  return svgMarkup(bot,frame,{size,state:status.id,decorative:false});
}

let instanceCount=0;

/** Small browser-only controller. SVG geometry, not a bitmap transform, carries the motion. */
export class FluidAvatar {
  constructor(host,{id='onda',state='idle',size=320,interactive=false,motion=true,intensity=.65,decorative=false}={}) {
    if(!host||typeof host.append!=='function')throw new TypeError('FluidAvatar needs a DOM host.');
    this.host=host;
    this.options={id:botFor(id).id,state:stateFor(state).id,size,interactive:!!interactive,motion:!!motion,intensity:clamp(Number(intensity)||0,0,1),decorative:!!decorative&&!interactive};
    this.phase=++instanceCount*1.618;
    this.time=this.phase;
    this.spring=0;this.velocity=0;this.held=false;
    this.gaze={x:0,y:0};this.target={x:0,y:0};
    this.profile={...profileFor(this.options.state)};
    this.goal={...this.profile};
    this.nextBlink=this.time+2.4+(this.phase%2.7);
    this.blinkStart=-100;
    this.frame=0;this.previous=0;this.visible=true;this.disposed=false;
    this.reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    host.innerHTML=renderStaticAvatar({id:this.options.id,state:this.options.state,size,decorative:this.options.decorative});
    this.svg=host.querySelector('svg');
    this.body=this.svg.querySelector('.fluid-body');
    this.left=this.svg.querySelector('.fluid-eye-left');
    this.right=this.svg.querySelector('.fluid-eye-right');
    if(interactive) {
      this.svg.setAttribute('role','button');this.svg.setAttribute('tabindex','0');
      this.svg.setAttribute('aria-keyshortcuts','Space Enter');
      this.svg.style.cursor='pointer';
    }
    this.listeners=[];
    const on=(target,type,fn,options)=>{target.addEventListener(type,fn,options);this.listeners.push(()=>target.removeEventListener(type,fn,options));};
    if(interactive) {
      on(this.svg,'pointermove',event=>{
        if(this.reduced.matches||!this.options.motion)return;
        const bounds=this.svg.getBoundingClientRect();
        this.target.x=clamp((event.clientX-bounds.left-bounds.width/2)/(bounds.width*.38),-1,1);
        this.target.y=clamp((event.clientY-bounds.top-bounds.height/2)/(bounds.height*.38),-1,1);
      },{passive:true});
      on(this.svg,'pointerleave',()=>{if(!this.held)this.target={x:0,y:0};});
      on(this.svg,'pointerdown',event=>{
        if(event.button!==0||this.reduced.matches||!this.options.motion)return;
        this.held=true;
        this.svg.setPointerCapture?.(event.pointerId);
      });
      on(this.svg,'pointerup',()=>this.release());
      on(this.svg,'pointercancel',()=>{this.held=false;this.target={x:0,y:0};});
      on(this.svg,'lostpointercapture',()=>{this.held=false;});
      on(this.svg,'keydown',event=>{
        if(event.code!=='Space'&&event.code!=='Enter')return;
        event.preventDefault();
        if(!event.repeat&&!this.reduced.matches&&this.options.motion)this.held=true;
      });
      on(this.svg,'keyup',event=>{
        if(event.code!=='Space'&&event.code!=='Enter')return;
        event.preventDefault();this.release();
      });
      on(this.svg,'blur',()=>{this.held=false;});
    }
    on(document,'visibilitychange',()=>this.sync());
    if(this.reduced.addEventListener)on(this.reduced,'change',()=>this.sync());
    if(typeof IntersectionObserver!=='undefined') {
      this.observer=new IntersectionObserver(entries=>{this.visible=entries[0].isIntersecting;this.sync();});
      this.observer.observe(host);
    }
    this.tick=this.tick.bind(this);
    this.updateIdentity();
    this.sync();
  }

  updateIdentity() {
    const bot=botFor(this.options.id);
    this.svg.dataset.bot=bot.id;
    this.svg.dataset.state=this.options.state;
    this.body.setAttribute('fill',bot.color);
    if(!this.options.decorative)this.svg.setAttribute('aria-label',this.options.interactive?'Appuyer sur '+bot.name+' et relâcher pour faire onduler sa forme':bot.name+' — '+stateFor(this.options.state).label);
  }

  set(options={}) {
    const priorState=this.options.state;
    if('id' in options)this.options.id=botFor(options.id).id;
    if('state' in options)this.options.state=stateFor(options.state).id;
    if('motion' in options)this.options.motion=!!options.motion;
    if('intensity' in options&&Number.isFinite(Number(options.intensity)))this.options.intensity=clamp(Number(options.intensity),0,1);
    this.goal={...profileFor(this.options.state)};
    this.updateIdentity();
    if(priorState!==this.options.state&&this.options.state==='joyful')this.pulse();
    this.sync();
  }

  release() {
    if(!this.held)return;
    this.held=false;
    if(this.options.motion&&!this.reduced.matches)this.velocity-=.9;
  }

  pulse() {
    if(!this.options.motion||this.reduced.matches||this.disposed)return;
    this.spring=.11;this.velocity=-.95;
    this.sync();
  }

  sync() {
    if(this.disposed)return;
    const active=this.options.motion&&!this.reduced.matches&&!document.hidden&&this.visible;
    if(!active) {
      cancelAnimationFrame(this.frame);this.frame=0;this.previous=0;this.held=false;
      this.profile={...this.goal};
      if(this.reduced.matches){this.spring=0;this.velocity=0;this.gaze={x:0,y:0};this.target={x:0,y:0};}
      this.draw(false);
    }else if(!this.frame) {
      this.previous=0;
      this.frame=requestAnimationFrame(this.tick);
    }
    this.svg.dataset.motion=active?'true':'false';
    this.svg.dataset.reducedMotion=this.reduced.matches?'true':'false';
    if(this.options.interactive)this.svg.setAttribute('aria-disabled',String(!this.options.motion||this.reduced.matches));
  }

  tick(timestamp) {
    if(this.disposed)return;
    const dt=this.previous?Math.min((timestamp-this.previous)/1000,.033):1/60;
    this.previous=timestamp;this.time+=dt;
    const follow=1-Math.exp(-dt*10);
    this.gaze.x=lerp(this.gaze.x,this.target.x,follow);
    this.gaze.y=lerp(this.gaze.y,this.target.y,follow);
    for(const key of Object.keys(this.profile))this.profile[key]=lerp(this.profile[key],this.goal[key],1-Math.exp(-dt*7));
    this.velocity+=((this.held?.145:0)-this.spring)*110*dt-this.velocity*14*dt;
    this.spring=clamp(this.spring+this.velocity*dt,-.12,.17);
    if(this.time>=this.nextBlink){this.blinkStart=this.time;this.nextBlink=this.time+4.3+Math.sin(this.time+this.phase)*1.3;}
    this.draw(true);
    this.frame=requestAnimationFrame(this.tick);
  }

  draw(animated) {
    const age=this.time-this.blinkStart;
    const blink=animated&&age>=0&&age<.19?1-Math.pow(Math.sin(age/.19*Math.PI),2):1;
    const frame=frameGeometry(botFor(this.options.id),{...this.profile,time:this.time,phase:this.phase,intensity:this.options.intensity,gazeX:this.gaze.x,gazeY:this.gaze.y,compression:this.spring,blink,still:this.reduced.matches});
    this.body.setAttribute('d',frame.body);
    this.left.setAttribute('d',frame.left);
    this.right.setAttribute('d',frame.right);
  }

  toSVG() {
    const copy=this.svg.cloneNode(true);
    copy.removeAttribute('tabindex');copy.removeAttribute('aria-keyshortcuts');copy.removeAttribute('aria-hidden');copy.removeAttribute('aria-disabled');
    copy.setAttribute('role','img');copy.setAttribute('aria-label',botFor(this.options.id).name+' — '+stateFor(this.options.state).label);
    copy.setAttribute('width','512');copy.setAttribute('height','512');copy.removeAttribute('style');
    copy.dataset.motion='false';
    return '<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(copy);
  }

  destroy() {
    this.disposed=true;cancelAnimationFrame(this.frame);this.observer?.disconnect();
    for(const remove of this.listeners)remove();
    this.svg.remove();
  }
}
