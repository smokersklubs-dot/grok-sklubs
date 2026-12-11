export type Cell=string|number|null;
export type Column={id:string;label:string;kind:"text"|"number";editable:boolean};
export type DataRow={id:string;cells:Cell[]};
export type DataGrid={type:"data-grid";title:string;columns:Column[];rows:DataRow[]};
export type Sort={column:string;direction:"asc"|"desc"};
export type Filter={column:string;op:"contains"|"eq"|"gte"|"lte";value:string|number};
const fail=():never=>{throw new Error("Invalid grid data");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return fail();return o;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)return fail();return Array.from(v) as unknown[];}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(v))return fail();return v;}
function cell(v:unknown,c:Column,str:(v:unknown)=>string):Cell{if(v===null)return null;if(c.kind==="text")return str(v);if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e12)return fail();return v;}
export function parseGrid(input:unknown,str:(v:unknown)=>string):DataGrid{
 const o=exact(input,["type","title","columns","rows"]);if(o.type!=="data-grid")return fail();
 const columns=list(o.columns,30).map(v=>{const c=exact(v,["id","label","kind","editable"]);if((c.kind!=="text"&&c.kind!=="number")||typeof c.editable!=="boolean")return fail();return {id:id(c.id),label:str(c.label),kind:c.kind,editable:c.editable} as Column;});
 if(!columns.length||new Set(columns.map(c=>c.id)).size!==columns.length)return fail();
 const rows=list(o.rows,5000).map(v=>{const r=exact(v,["id","cells"]);const cells=list(r.cells,columns.length);if(cells.length!==columns.length)return fail();return {id:id(r.id),cells:cells.map((v,i)=>cell(v,columns[i],str))};});
 if(rows.length*columns.length>50000||new Set(rows.map(r=>r.id)).size!==rows.length)return fail();
 return {type:"data-grid",title:str(o.title),columns,rows};
}
export function queryGrid(grid:DataGrid,search:string,filters:Filter[],sort:Sort[]){
 const idx=(id:string)=>grid.columns.findIndex(c=>c.id===id);
 const needle=search.toLowerCase();
 const rows=grid.rows.filter(r=>(!needle||r.cells.some(c=>String(c??"").toLowerCase().includes(needle)))&&filters.every(f=>{
  const i=idx(f.column);if(i<0)return false;const v=r.cells[i];
  switch(f.op){case "contains":return String(v??"").toLowerCase().includes(String(f.value).toLowerCase());case "eq":return v===f.value;case "gte":return typeof v==="number"&&typeof f.value==="number"&&v>=f.value;case "lte":return typeof v==="number"&&typeof f.value==="number"&&v<=f.value;default:return false;}
 }));
 return rows.sort((a,b)=>{for(const s of sort){const i=idx(s.column);if(i<0)continue;const x=a.cells[i],y=b.cells[i];if(x===y)continue;if(x===null)return 1;if(y===null)return -1;const cmp=typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y));if(cmp)return s.direction==="asc"?cmp:-cmp;}return 0;});
}
export function editCell(grid:DataGrid,rowId:string,columnId:string,value:unknown):DataGrid{
 const i=grid.columns.findIndex(c=>c.id===columnId);if(i<0||!grid.columns[i].editable||!grid.rows.some(r=>r.id===rowId))return fail();
 const next=cell(value,grid.columns[i],v=>{if(typeof v!=="string"||v.length>4000)return fail();return v;});
 return {...grid,rows:grid.rows.map(r=>r.id===rowId?{...r,cells:r.cells.map((c,j)=>i===j?next:c)}:r)};
}
export function stats(rows:DataRow[],index:number){const v=rows.map(r=>r.cells[index]).filter((x):x is number=>typeof x==="number");const sum=v.reduce((a,b)=>a+b,0);return {count:v.length,sum,mean:v.length?sum/v.length:null,min:v.length?Math.min(...v):null,max:v.length?Math.max(...v):null};}
export function groupRows(rows:DataRow[],index:number){const groups=new Map<Cell,DataRow[]>();for(const r of rows){const key=r.cells[index];if(key===undefined)return fail();const g=groups.get(key)??[];g.push(r);groups.set(key,g);}return groups;}
export function pivotSum(rows:DataRow[],rowIndex:number,colIndex:number,valueIndex:number){
 const result=new Map<Cell,Map<Cell,number>>();
 for(const r of rows){const a=r.cells[rowIndex],b=r.cells[colIndex],v=r.cells[valueIndex];if(a===undefined||b===undefined||v===undefined)return fail();if(typeof v!=="number")continue;const m=result.get(a)??new Map<Cell,number>();m.set(b,(m.get(b)??0)+v);result.set(a,m);}
 return result;
}
