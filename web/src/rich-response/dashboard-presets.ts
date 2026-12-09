import type {DashboardBlock,DashboardSource,BoundWidget} from "./dashboard-contract.ts";
export type DashboardPreset="sales"|"finance"|"marketing"|"project";
export function dashboardPreset(kind:DashboardPreset,asOf:string):DashboardBlock{
 const configs={
 sales:{title:"Sales dashboard",label:"Sales records",unit:"EUR",metric:"Sales total",category:"Sales by category"},
 finance:{title:"Finance dashboard",label:"Financial entries",unit:"EUR",metric:"Net recorded amount",category:"Amount by category"},
 marketing:{title:"Marketing dashboard",label:"Marketing event records",unit:"events",metric:"Recorded events",category:"Events by channel"},
 project:{title:"Project dashboard",label:"Recorded effort",unit:"hours",metric:"Recorded effort",category:"Effort by workstream"}
 } as const;
 if(!Object.hasOwn(configs,kind))throw new Error("Unknown preset");
 const c=configs[kind];
 const source:DashboardSource={id:"records",label:c.label,unit:c.unit,attribution:"Empty template — replace with authorized records",asOf,rows:[]};
 const widget=(id:string,title:string,kind:BoundWidget["kind"],aggregate:BoundWidget["aggregate"],groupBy:BoundWidget["groupBy"],span:1|2=1):BoundWidget=>({id,title,kind,aggregate,groupBy,span,sourceId:source.id});
 return {type:"dashboard",title:c.title,description:"Empty reusable template. Supply comparable records and verify their provenance before interpretation.",sources:[source],widgets:[widget("total",c.metric,"kpi","sum","category"),widget("count","Record count","kpi","count","category"),widget("trend","Daily totals","line","sum","date",2),widget("categories",c.category,"bar","sum","category",2),widget("records","Underlying records","table","count","date",2)]};
}
