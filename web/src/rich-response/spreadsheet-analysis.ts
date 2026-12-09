import type {DataGrid,Cell} from "./data-grid.ts";
import type {ComparisonChart} from "./chart-controls.ts";
export type Aggregate="sum"|"mean"|"count"|"min"|"max";
export function pivotMatrix(grid:DataGrid,rowId:string,colId:string,valueId:string,aggregate:Aggregate){
 const a=grid.columns.findIndex(c=>c.id===rowId),b=grid.columns.findIndex(c=>c.id===colId),v=grid.columns.findIndex(c=>c.id===valueId);
 if(a<0||b<0||v<0||grid.columns[v].kind!=="number"||!["sum","mean","count","min","max"].includes(aggregate))throw new Error("Invalid pivot");
 const rowKeys=[...new Set(grid.rows.map(r=>r.cells[a]))],colKeys=[...new Set(grid.rows.map(r=>r.cells[b]))];
 if(rowKeys.length>100||colKeys.length>100||rowKeys.length*colKeys.length>2500)throw new Error("Pivot too large");
 const groups=new Map<Cell,Map<Cell,number[]>>();
 for(const r of grid.rows){const n=r.cells[v];if(typeof n!=="number")continue;const m=groups.get(r.cells[a])??new Map<Cell,number[]>();const values=m.get(r.cells[b])??[];values.push(n);m.set(r.cells[b],values);groups.set(r.cells[a],m);}
 return {rowKeys,colKeys,values:rowKeys.map(row=>colKeys.map(col=>{const x=groups.get(row)?.get(col)??[];if(aggregate==="count")return x.length;if(!x.length)return null;const sum=x.reduce((s,n)=>s+n,0);return aggregate==="sum"?sum:aggregate==="mean"?sum/x.length:aggregate==="min"?Math.min(...x):Math.max(...x);}))};
}
export function flagOutliers(grid:DataGrid,columnId:string){
 const i=grid.columns.findIndex(c=>c.id===columnId&&c.kind==="number");if(i<0)throw new Error("Invalid column");
 const values=grid.rows.map(r=>r.cells[i]).filter((v):v is number=>typeof v==="number").sort((a,b)=>a-b);
 if(values.length<4)return [];
 const quantile=(p:number)=>{const j=(values.length-1)*p,k=Math.floor(j);return values[k]+(values[Math.min(k+1,values.length-1)]-values[k])*(j-k);};
 const q1=quantile(.25),q3=quantile(.75),iqr=q3-q1;
 if(iqr===0)return [];
 const low=q1-1.5*iqr,high=q3+1.5*iqr;
 return grid.rows.flatMap(r=>{const v=r.cells[i];return typeof v==="number"&&(v<low||v>high)?[{rowId:r.id,value:v,low,high}]:[];});
}
export function chartFromGrid(grid:DataGrid,labelId:string,valueIds:string[],kind:"line"|"bar",unit=""):ComparisonChart{
 const l=grid.columns.findIndex(c=>c.id===labelId),indices=valueIds.map(id=>grid.columns.findIndex(c=>c.id===id&&c.kind==="number"));
 if(l<0||!indices.length||indices.length>8||new Set(valueIds).size!==valueIds.length||indices.some(i=>i<0)||grid.rows.length>200||!grid.rows.length)throw new Error("Select at most 200 rows and 8 numeric series");
 if(grid.rows.some(r=>indices.some(i=>typeof r.cells[i]!=="number")))throw new Error("Missing values require explicit handling");
 return {version:1,title:grid.title.slice(0,200),kind,unit:unit.slice(0,32),labels:grid.rows.map(r=>String(r.cells[l]??"").slice(0,120)),series:indices.map((i,j)=>({id:"s"+j,label:grid.columns[i].label.slice(0,120),values:grid.rows.map(r=>r.cells[i] as number)}))};
}
