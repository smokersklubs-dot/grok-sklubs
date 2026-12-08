import {parseForm,validateAnswers,type Field,type FormBlock,type Answers} from "./form-contract.ts";
import {aggregateChoices} from "./form-analysis.ts";
function field(id:string,kind:Field["kind"],label:string,options:string[]=[]):Field{return {id,kind,label,options,required:true,min:null,max:null,when:null};}
export type TemplateId="feedback"|"market-study"|"project-brief";
export function formTemplate(id:TemplateId):FormBlock{
 const templates:Record<TemplateId,FormBlock>={
  feedback:{type:"form",title:"Feedback",description:"Share your experience.",steps:[{title:"Experience",fields:[field("rating","radio","Satisfaction",["Low","Medium","High"]),{...field("comment","textarea","Comment"),required:false}]}]},
  "market-study":{type:"form",title:"Market study",description:"Anonymous preference questionnaire.",steps:[{title:"Preferences",fields:[field("frequency","radio","Frequency",["Never","Occasionally","Often"]),field("priority","multiselect","Priorities",["Price","Quality","Delivery"])]}]},
  "project-brief":{type:"form",title:"Project brief",description:"Describe a project without including secrets.",steps:[{title:"Project",fields:[field("goal","textarea","Goal"),field("budget","radio","Budget range",["Small","Medium","Large"])]}]}
 };
 if(!Object.hasOwn(templates,id))throw new Error("Unknown template");
 return parseForm(templates[id],v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
}
export function responseDashboard(form:FormBlock,responses:Answers[]){
 if(!Array.isArray(responses)||responses.length>5000)throw new Error("Response limit");
 for(const r of responses)if(Object.keys(validateAnswers(form,r).errors).length)throw new Error("Invalid response");
 const fields=form.steps.flatMap(s=>s.fields).filter(f=>["radio","select","multiselect","checkbox"].includes(f.kind));
 if(fields.length>20)throw new Error("Dashboard field limit");
 return {total:responses.length,sections:fields.map(f=>({fieldId:f.id,...aggregateChoices(form,f.id,responses)}))};
}
