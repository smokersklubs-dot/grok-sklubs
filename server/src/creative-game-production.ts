import {createHash} from "node:crypto";
export const engines=["native-web","phaser","three-js","godot","unity","unreal","playcanvas"] as const;
export type GameEngine=typeof engines[number];
export const productionStages=["design","whitebox","assets","integration","playtest","export"] as const;
export type ProductionStage=typeof productionStages[number];
const fail=():never=>{throw Error("Invalid game production document");};
function obj(v:unknown,keys:readonly string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail();return o;}
function str(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))return fail();return v;}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return fail();return v;}
function arr(v:unknown,min:number,max:number){if(!Array.isArray(v)||v.length<min||v.length>max)return fail();return Array.from(v) as unknown[];}
function integer(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return fail();return v;}
function digest(v:unknown){if(typeof v!=="string"||!/^[a-f0-9]{64}$/.test(v))return fail();return v;}
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function parseGameProduction(raw:unknown){
 const o=obj(raw,["version","revision","title","genre","dimension","engine","platform","loop","artDirection","chapters","assets","acceptance","budgetCents"]);
 if(o.version!==1||!engines.includes(o.engine as GameEngine)||!["2d","3d"].includes(o.dimension as string)||!["chat-web","desktop","mobile"].includes(o.platform as string))return fail();
 const engine=o.engine as GameEngine,dimension=o.dimension as "2d"|"3d",platform=o.platform as "chat-web"|"desktop"|"mobile";
 if((engine==="native-web"||engine==="phaser")&&dimension==="3d"||["native-web","phaser","three-js","playcanvas"].includes(engine)&&platform!=="chat-web")return fail();
 const assets=arr(o.assets,0,100).map(v=>{const a=obj(v,["id","kind","description","status","sha256","rights"]);if(!["mesh","texture","sprite","motion","audio","vfx","ui","scene"].includes(a.kind as string)||!["planned","placeholder","approved"].includes(a.status as string)||!["original","licensed","unreviewed"].includes(a.rights as string))return fail();const sha=a.sha256===null?null:digest(a.sha256);if(a.status==="approved"&&(!sha||a.rights==="unreviewed"))return fail();return {id:id(a.id),kind:a.kind as string,description:str(a.description,300),status:a.status as string,sha256:sha,rights:a.rights as string};});
 if(new Set(assets.map(a=>a.id)).size!==assets.length)return fail();
 const chapters=arr(o.chapters,1,16).map(v=>{const c=obj(v,["id","goal","assets","entry","exit"]);const refs=arr(c.assets,0,40).map(id);if(new Set(refs).size!==refs.length||refs.some(r=>!assets.some(a=>a.id===r)))return fail();return {id:id(c.id),goal:str(c.goal,300),assets:refs,entry:str(c.entry,200),exit:str(c.exit,200)};});
 if(new Set(chapters.map(c=>c.id)).size!==chapters.length)return fail();
 const result={version:1 as const,revision:integer(o.revision,1,1000000),title:str(o.title,100),genre:str(o.genre,80),dimension,engine,platform,loop:str(o.loop,600),artDirection:str(o.artDirection,600),chapters,assets,acceptance:arr(o.acceptance,1,20).map(v=>str(v,250)),budgetCents:integer(o.budgetCents,0,1000000)};
 if(Buffer.byteLength(JSON.stringify(result))>100000)return fail();
 return result;
}
export type GameProduction=ReturnType<typeof parseGameProduction>;
export const gameProductionDigest=(raw:unknown)=>hash(parseGameProduction(raw));
export function routeGameProduction(raw:unknown){
 const spec=parseGameProduction(raw);
 return {spec,digest:hash(spec),adapter:spec.engine,executionAvailable:spec.engine==="native-web"?"existing exploration generator only":"requires engine qualification",stageOrder:productionStages,assetPlaceholders:spec.assets.filter(a=>a.status!=="approved").map(a=>a.id),automaticSpendAuthorized:false,externalEngineVerified:false};
}
export function reviseGameProduction(before:unknown,after:unknown,expected:unknown){
 const a=parseGameProduction(before),b=parseGameProduction(after);
 if(hash(a)!==expected||b.revision!==a.revision+1)throw Error("Game revision changed");
 return b;
}
export type StageEvidence={stage:ProductionStage;specDigest:string;artifactDigest:string;checksPassed:number;checksFailed:number;kind:"local-execution"|"human-review"};
// Report-only: these are supplied evidence descriptors, not independent test execution or access grants.
export function assessProductionStages(raw:unknown,evidence:unknown){
 const spec=parseGameProduction(raw),specDigest=hash(spec);
 const entries=arr(evidence,0,6).map(v=>{const e=obj(v,["stage","specDigest","artifactDigest","checksPassed","checksFailed","kind"]);if(!productionStages.includes(e.stage as ProductionStage)||digest(e.specDigest)!==specDigest||!["local-execution","human-review"].includes(e.kind as string))return fail();return {stage:e.stage as ProductionStage,specDigest,artifactDigest:digest(e.artifactDigest),checksPassed:integer(e.checksPassed,0,1000000),checksFailed:integer(e.checksFailed,0,1000000),kind:e.kind as StageEvidence["kind"]};});
 if(new Set(entries.map(e=>e.stage)).size!==entries.length)return fail();
 let blocked=false;
 const stages=productionStages.map(stage=>{const e=entries.find(x=>x.stage===stage),eligible=!!e&&e.checksPassed>0&&e.checksFailed===0&&(!(stage==="whitebox"||stage==="playtest"||stage==="export")||e.kind==="local-execution")&&(!(stage==="assets"||stage==="integration"||stage==="export")||spec.assets.every(a=>a.status==="approved"));const status=blocked?"blocked-by-prior-stage":eligible?"evidence-supplied":"missing-or-failed-evidence";if(status!=="evidence-supplied")blocked=true;return {stage,status};});
 return {specDigest,stages,next:stages.find(x=>x.status!=="evidence-supplied")?.stage??null,independentlyVerified:false,releaseAuthorized:false,aaaQualityVerified:false};
}
