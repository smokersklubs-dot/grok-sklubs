import {fieldKinds,parseForm,validValue,type FieldKind,type Field,type Answer} from "./form-contract.ts";
export const standaloneFieldKinds=[...fieldKinds,"password-input","file-input"] as const;
export type StandaloneFieldKind=typeof standaloneFieldKinds[number];
type OrdinaryFields={ [K in FieldKind]:{type:K;label:string;required:boolean;options:string[];min:number|null;max:number|null} }[FieldKind];
export type StandaloneFieldBlock=OrdinaryFields|{type:"password-input";label:string}|{type:"file-input";label:string};
function exact(o:Record<string,unknown>,keys:string[]){if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))throw new Error("Invalid standalone field keys");}
export function parseStandaloneField(o:Record<string,unknown>,str:(v:unknown)=>string):StandaloneFieldBlock{
 const type=o.type;
 if(type==="password-input"||type==="file-input"){
  exact(o,["type","label"]);const label=str(o.label);if(!label.trim()||label.length>200)throw new Error("Invalid label");return {type,label};
 }
 if(!fieldKinds.includes(type as FieldKind))throw new Error("Unknown field");
 exact(o,["type","label","required","options","min","max"]);
 const form=parseForm({type:"form",title:"",description:"",steps:[{title:"",fields:[{id:"field",kind:type,label:o.label,required:o.required,options:o.options,min:o.min,max:o.max,when:null}]}]},str);
 const f=form.steps[0].fields[0];if(!f.label.trim())throw new Error("Invalid label");
 return {type:f.kind,label:f.label,required:f.required,options:f.options,min:f.min,max:f.max} as OrdinaryFields;
}
export function fieldFromBlock(b:OrdinaryFields):Field{return {id:"field",kind:b.type,label:b.label,required:b.required,options:b.options,min:b.min,max:b.max,when:null};}
export function validateStandaloneValue(f:Field,v:Answer|undefined):string|undefined{
 const empty=v===undefined||typeof v==="string"&&!v.trim()||Array.isArray(v)&&!v.length;
 if(empty)return f.required?"Required":undefined;
 return validValue(f,v)?undefined:"Invalid value";
}
// File selection is local only. Do not read file contents or forward its name.
export const LOCAL_FILE_LIMITS={count:5,bytesPerFile:20_000_000,totalBytes:50_000_000} as const;
export function validateLocalSelection(files:readonly {size:number}[]){
 if(!Array.isArray(files)||files.length>LOCAL_FILE_LIMITS.count)throw new Error("Select at most five files.");
 let bytes=0;
 for(const f of files){if(!Number.isSafeInteger(f.size)||f.size<0||f.size>LOCAL_FILE_LIMITS.bytesPerFile)throw new Error("File size limit exceeded.");bytes+=f.size;if(bytes>LOCAL_FILE_LIMITS.totalBytes)throw new Error("Total file size limit exceeded.");}
 return {count:files.length,bytes};
}
