import { capabilityProjection, schemaFingerprint, type CapabilitySource } from "./universal-capabilities.js";
import { describeOperation, preflightOperation } from "./universal-operation-contract.js";
import { sheetArgs, type SheetAppend } from "./workflow-sheets-contract.js";
import { boundedJson, type Json } from "./workflow-data.js";
import { WORKFLOW_WHOLE_REF, stableWorkflowPointer } from "./workflow-reference.js";

export type ConnectorWriteOp={kind:"connector_write";botId:string;capabilityId:string;schemaHash:string;input:Record<string,Json>};
export type WriteScope={ownerId:string;draftId:string;revision:number;runId:string;nodeId:string;botId:string;generation:number};
export type NativeIdentity={accountId:string;app:string;identity:string;credentialFingerprint:string};
type CommonPin=WriteScope&NativeIdentity&{capabilityId:string;schemaHash:string};
export type LabelPin=CommonPin&{operation:"mail_label";args:{id:string;add:string[]}};
export type SheetsPin=CommonPin&{operation:"sheet_append";args:SheetAppend};
export type ConnectorWritePin=LabelPin|SheetsPin;
const identifier=/^[A-Za-z0-9_.:-]{1,120}$/;
const hex=/^[a-f0-9]{64}$/;
const ref={test:(value:string)=>{const m=WORKFLOW_WHOLE_REF.exec(value);return !!m&&(!m[1]!.startsWith("#")||!!stableWorkflowPointer(m[1]!));}};
const fail=():never=>{throw Error("Écriture de connecteur indisponible, contrat ou périmètre invalide.");};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const message=/^[A-Za-z0-9_-]{1,120}$/;
const label=/^Label_[A-Za-z0-9_-]{1,100}$/;
export function parseConnectorWriteOp(raw:unknown):ConnectorWriteOp{
 if(!plain(raw)||raw.kind!=="connector_write"||Object.keys(raw).some(k=>!["kind","bot_id","capability_id","schema_hash","input"].includes(k))||
    typeof raw.bot_id!=="string"||!identifier.test(raw.bot_id)||typeof raw.capability_id!=="string"||!hex.test(raw.capability_id)||
    typeof raw.schema_hash!=="string"||!hex.test(raw.schema_hash)||!plain(raw.input))return fail();
 const input=boundedJson(raw.input) as Record<string,Json>;
 if(Object.keys(input).sort().join(",")==="range,spreadsheet_id,values"){
  const valid=(v:unknown)=>typeof v==="string"&&v.length>0&&v.length<=1000;
  if(!valid(input.range)||!valid(input.spreadsheet_id)||!(typeof input.values==="string"?ref.test(input.values):Array.isArray(input.values)&&input.values.length>=1&&input.values.length<=100&&input.values.every(row=>Array.isArray(row)&&row.length>=1&&row.length<=30&&row.every(valid))))return fail();
  return {kind:"connector_write",botId:raw.bot_id,capabilityId:raw.capability_id,schemaHash:raw.schema_hash,input};
 }
 if(Object.keys(input).some(k=>!["id","add"].includes(k))||!Object.hasOwn(input,"id")||!Object.hasOwn(input,"add"))return fail();
 // Whole references preserve the type; interpolated partial identifiers and labels are never accepted.
 const valid=(v:unknown,re:RegExp)=>typeof v==="string"&&(re.test(v)||ref.test(v));
 if(!valid(input.id,message)||!(typeof input.add==="string"?ref.test(input.add):Array.isArray(input.add)&&input.add.length>=1&&input.add.length<=10&&input.add.every(v=>valid(v,label))))return fail();
 return {kind:"connector_write",botId:raw.bot_id,capabilityId:raw.capability_id,schemaHash:raw.schema_hash,input};
}
export function writeCapability(sources:CapabilitySource[],op:ConnectorWriteOp){
 const {capability,fields}=describeOperation(sources,op.capabilityId);
 if(capability.adapter!=="native"||!["mail_label","sheet_append"].includes(capability.operation)||capability.effect!=="write-declared"||capability.connectionState!=="configured"||capability.schemaHash!==op.schemaHash)return fail();
 return {capability,fields};
}
export function pinnedConnectorWrite(sources:CapabilitySource[],scope:WriteScope,op:ConnectorWriteOp,identity:NativeIdentity,args:unknown):ConnectorWritePin{
 const {capability}=writeCapability(sources,op);
 if(scope.botId!==op.botId||identity.accountId!==capability.connectionId||identity.app!==(capability.operation==="sheet_append"?"gsheets":"gmail")||!identity.identity||!hex.test(identity.credentialFingerprint)||!Number.isSafeInteger(scope.generation)||!Number.isSafeInteger(scope.revision)||scope.revision<1)return fail();
 preflightOperation(sources,op.capabilityId,op.schemaHash,args);
 if(capability.operation==="sheet_append")return {...scope,...identity,capabilityId:op.capabilityId,schemaHash:op.schemaHash,operation:"sheet_append",args:sheetArgs(args,true)};
 if(!plain(args)||Object.keys(args).sort().join(",")!=="add,id"||typeof args.id!=="string"||!message.test(args.id)||!Array.isArray(args.add)||args.add.length<1||args.add.length>10||args.add.some(x=>typeof x!=="string"||!label.test(x))||new Set(args.add).size!==args.add.length)return fail();
 return {...scope,...identity,capabilityId:op.capabilityId,schemaHash:op.schemaHash,operation:"mail_label",args:{id:args.id,add:[...args.add] as string[]}};
}
export function connectorWriteHash(pin:ConnectorWritePin):string{
 const hash=schemaFingerprint(pin);
 if(!hash)return fail();return hash;
}
/** Native provider evidence. No network here, no generic provider annotation grants permission. */
export async function executePinnedLabel(pin:LabelPin,ports:{
 current:()=>boolean;
 labels:()=>Promise<unknown>;
 modify:(messageId:string,labels:string[])=>Promise<unknown>;
}):Promise<{messageId:string;addedLabelIds:string[];verified:true}>{
 if(!ports.current())return fail();
 const labels=await ports.labels();
 if(!Array.isArray(labels)||!pin.args.add.every(id=>labels.some(v=>plain(v)&&v.id===id&&v.type==="user"))||!ports.current())return fail();
 const result=await ports.modify(pin.args.id,pin.args.add);
 // Provider's actual response, not the model or a fabricated successful null.
 if(!plain(result)||result.id!==pin.args.id||!Array.isArray(result.labelIds)||!pin.args.add.every(id=>(result.labelIds as unknown[]).includes(id)))throw Error("Réponse de l'écriture non vérifiable ; ne pas relancer.");
 return {messageId:pin.args.id,addedLabelIds:pin.args.add,verified:true};
}
