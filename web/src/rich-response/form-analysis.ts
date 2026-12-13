import {validateAnswers,type FormBlock,type Answers} from "./form-contract.ts";
import type {DataGrid} from "./data-grid.ts";
import type {ChartBlock} from "./chart-contract.ts";
// Local, explicit aggregation. Does not collect, persist, submit or transmit responses.
export function aggregateChoices(form:FormBlock,fieldId:string,responses:Answers[]):{table:DataGrid;chart:ChartBlock;respondents:number}{
 if(!Array.isArray(responses)||responses.length>5000)throw new Error("Response limit");
 const field=form.steps.flatMap(s=>s.fields).find(f=>f.id===fieldId);
 if(!field||!["select","radio","multiselect","checkbox"].includes(field.kind))throw new Error("Choice field required");
 const options=field.kind==="checkbox"?["Yes","No"]:field.options;
 const counts=new Map(options.map(o=>[o,0]));let respondents=0;
 for(const response of responses){
  const result=validateAnswers(form,response);
  if(Object.keys(result.errors).length)throw new Error("Incomplete response");
  if(!Object.hasOwn(result.values,fieldId))continue;
  const v=result.values[fieldId];
  const selected=typeof v==="boolean"?[v?"Yes":"No"]:Array.isArray(v)?v:[String(v)];
  respondents++;
  for(const key of selected)counts.set(key,(counts.get(key)??0)+1);
 }
 const points=options.map(label=>({label,value:counts.get(label)??0}));
 const title=field.label;
 return {respondents,table:{type:"data-grid",title,columns:[{id:"option",label:"Option",kind:"text",editable:false},{id:"count",label:"Count",kind:"number",editable:false}],rows:points.map((p,i)=>({id:"r"+i,cells:[p.label,p.value]}))},chart:{type:"bar-chart",title,points}};
}
