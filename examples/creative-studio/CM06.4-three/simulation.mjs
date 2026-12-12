export function landscape(seed,size=33){
 if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(size)||size<9||size>129||size%2===0)throw Error("Invalid landscape");
 let s=seed>>>0;const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const phase=rand()*Math.PI*2,heights=[],plants=[];
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){const u=x/(size-1)*2-1,v=z/(size-1)*2-1,d=Math.max(Math.abs(u),Math.abs(v));const edge=Math.max(0,(d-.48)/.52);const h=Math.round((Math.sin(u*8+phase)*Math.cos(v*6-phase)*.75+.9)*edge*1000)/1000;heights.push(h);if(d>.68&&h>.22&&rand()<.11)plants.push({x,z,height:h,scale:.7+rand()*.8});}
 return {version:1,seed,size,heights,plants};
}

export function atmosphere(tick,seed=0){
 if(!Number.isSafeInteger(tick)||tick<0||!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw Error("Invalid clock");
 const hour=(8+tick/3600)%24,angle=(hour-6)/24*Math.PI*2,sun=Math.max(0,Math.sin(angle)),period=Math.floor(tick/1800);
 const weather=["clear","cloudy","rain"][((Math.imul((seed+period)>>>0,2654435761)>>>0)%3)];
 const cloud=weather==="clear"?0:weather==="cloudy"?.45:.75;
 return {hour,sun,weather,cloud,light:.15+sun*(1-cloud*.65),rain:weather==="rain"?1:0};
}

export function agentDecision({health,distance,visible,hasTarget}){
 if(!Number.isFinite(health)||health<0||health>100||!Number.isFinite(distance)||distance<0||typeof visible!=="boolean"||typeof hasTarget!=="boolean")throw Error("Invalid agent");
 if(health===0)return "disabled";if(health<=25)return "retreat";if(visible&&distance<=1.5)return "attack";if(visible&&distance<=6)return "pursue";return hasTarget?"patrol":"idle";
}

export function newEconomy(){return {coins:0,potions:0,health:100,rewarded:[],lastAttack:-60};}

export function action(state,event){
 const s={...state,rewarded:[...state.rewarded]};
 if(!event||typeof event.type!=="string")throw Error("Invalid event");
 if(event.type==="reward"){if(typeof event.id!=="string"||!/^[a-zA-Z0-9:_-]{1,48}$/.test(event.id))throw Error("Invalid reward");if(!s.rewarded.includes(event.id)){if(s.rewarded.length>=1000)throw Error("Reward limit");s.rewarded.push(event.id);s.coins+=5;}}
 else if(event.type==="buy"){if(s.coins<10||s.potions>=5)throw Error("Purchase unavailable");s.coins-=10;s.potions++;}
 else if(event.type==="heal"){if(s.potions<1||s.health===100||s.health===0)throw Error("Heal unavailable");s.potions--;s.health=Math.min(100,s.health+25);}
 else if(event.type==="damage"){if(!Number.isInteger(event.amount)||event.amount<1||event.amount>25)throw Error("Invalid damage");s.health=Math.max(0,s.health-event.amount);}
 else if(event.type==="attack"){if(!Number.isSafeInteger(event.tick)||event.tick<0||event.tick-s.lastAttack<30||s.health===0||!Number.isFinite(event.distance)||event.distance<0||event.distance>1.5||event.visible!==true)throw Error("Attack unavailable");s.lastAttack=event.tick;}
 else throw Error("Unknown event");return s;
}

export function createTrace(max=3600){
 if(!Number.isInteger(max)||max<1||max>36000)throw Error("Invalid trace limit");const frames=[];let truncated=false;
 return {record(input,pose){if(frames.length===max){truncated=true;return false;}if(!input||![input.x,input.z].every(v=>Number.isFinite(v)&&Math.abs(v)<=1)||typeof input.jump!=="boolean"||!pose||![pose.x,pose.y,pose.z].every(Number.isFinite))throw Error("Invalid frame");frames.push({input:{x:input.x,z:input.z,jump:input.jump},pose:{x:pose.x,y:pose.y,z:pose.z}});return true;},export(){return {version:1,hz:60,truncated,frames:frames.map(f=>({input:{...f.input},pose:{...f.pose}}))}}};
}

export function compareTraces(a,b,tolerance=.001){
 if(!Number.isFinite(tolerance)||tolerance<0||tolerance>.1||!a||!b||a.version!==1||b.version!==1||a.hz!==60||b.hz!==60||!Array.isArray(a.frames)||!Array.isArray(b.frames)||a.frames.length>36000||b.frames.length>36000)throw Error("Invalid traces");
 if(a.truncated||b.truncated||a.frames.length!==b.frames.length)return {match:false,reason:"incomplete-or-length",maxError:null};let maxError=0;
 for(let i=0;i<a.frames.length;i++){const f=a.frames[i],g=b.frames[i];if(!f?.input||!g?.input||!f.pose||!g.pose||![f.input.x,f.input.z,g.input.x,g.input.z].every(Number.isFinite)||typeof f.input.jump!=="boolean"||typeof g.input.jump!=="boolean"||f.input.x!==g.input.x||f.input.z!==g.input.z||f.input.jump!==g.input.jump)return {match:false,reason:"input",tick:i,maxError};const d=Math.hypot(f.pose.x-g.pose.x,f.pose.y-g.pose.y,f.pose.z-g.pose.z);if(!Number.isFinite(d))throw Error("Invalid pose");maxError=Math.max(maxError,d);if(d>tolerance)return {match:false,reason:"pose",tick:i,maxError};}
 return {match:true,maxError};
}
