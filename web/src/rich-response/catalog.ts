import type { Block } from "./contract";
const families = {
 layout: ["group","row","column","grid","card","divider","spacer","tabs","accordion","section","split","stack"],
 visualization: ["table","line-chart","bar-chart","area-chart","pie-chart","scatter-chart","histogram","heatmap","radar-chart","bubble-chart","treemap","waterfall","funnel","sankey","boxplot","candlestick","gauge","sparkline","choropleth","network-chart"],
 forms: ["form","text-input","number-input","email-input","password-input","textarea","select","multiselect","checkbox","radio","date-input","time-input","file-input","range-input","color-input"],
 navigation: ["breadcrumb","pagination","stepper","menu","sidebar","toolbar","link","anchor","segmented-navigation","command-menu"],
 indicators: ["metric","badge","status","progress","rating","trend","delta","counter","score","alert","notification","stat-card"],
 controls: ["button","toggle","slider","search","filter","sort","reset","copy","download","expand","collapse","refresh","increment","decrement","submit"],
 media: ["image","gallery","video","audio","document-preview","code-preview","svg-preview","carousel","media-caption","file-card"],
 specialized: ["text","calculator","simulator","comparison","timeline","map","flowchart","mindmap","orgchart","kanban","calendar","dashboard","data-grid","quiz","poll","checklist","budget","unit-converter","artifact-reference","formula"]
} as const;
export type Family = keyof typeof families;
const implemented = {"image":true,"gallery":true,"video":true,"audio":true,"document-preview":true,"code-preview":true,"svg-preview":true,"carousel":true,"media-caption":true,"file-card":true,"button":true,"toggle":true,"slider":true,"search":true,"filter":true,"sort":true,"reset":true,"copy":true,"download":true,"expand":true,"collapse":true,"refresh":true,"increment":true,"decrement":true,"submit":true,"breadcrumb":true,"pagination":true,"stepper":true,"menu":true,"sidebar":true,"toolbar":true,"link":true,"anchor":true,"segmented-navigation":true,"command-menu":true,"text-input":true,"number-input":true,"email-input":true,"password-input":true,"textarea":true,"select":true,"multiselect":true,"checkbox":true,"radio":true,"date-input":true,"time-input":true,"file-input":true,"range-input":true,"color-input":true,"row":true,"column":true,"grid":true,"card":true,"divider":true,"spacer":true,"tabs":true,"accordion":true,"section":true,"split":true,"stack":true,"badge":true,"status":true,"progress":true,"rating":true,"trend":true,"delta":true,"counter":true,"score":true,"alert":true,"notification":true,"stat-card":true,dashboard:true,comparison:true,timeline:true,calendar:true,kanban:true,map:true,choropleth:true,flowchart:true,mindmap:true,orgchart:true,calculator:true,simulator:true,quiz:true,poll:true,form:true,"data-grid":true,sankey:true,text:true,metric:true,table:true,group:true,"line-chart":true,"bar-chart":true,"area-chart":true,"pie-chart":true,"scatter-chart":true,sparkline:true,"histogram":true,"heatmap":true,"radar-chart":true,"bubble-chart":true,"treemap":true,"waterfall":true,"funnel":true,"boxplot":true,"candlestick":true,"gauge":true,"network-chart":true} satisfies Record<Block["type"],true>;
export type CatalogEntry = Readonly<{ id:string; family:Family; status:"candidate"|"planned" }>;
export const catalog: readonly CatalogEntry[] = Object.freeze(
 (Object.keys(families) as Family[]).flatMap(family => families[family].map(id =>
 Object.freeze({id,family,status:Object.hasOwn(implemented,id)?"candidate" as const:"planned" as const})))
);
// Candidate means parser and renderer source exist, not production-qualified.
export function candidateComponentIds(): Block["type"][] {
 return Object.keys(implemented) as Block["type"][];
}
