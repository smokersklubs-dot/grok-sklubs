import {createSheet,applyCommands,moveHistory} from "./spreadsheet-state";
import {materialize} from "./spreadsheet-formula";
import {useMemo,useState} from "react";
import {queryGrid,stats,groupRows,pivotSum,type DataGrid,type Sort,type Filter,type Cell} from "./data-grid";
import {toCsv} from "./advanced-math";
export function DataGridView({grid}:{grid:DataGrid}){return <GridSession key={JSON.stringify(grid)} initial={grid}/>;}
function GridSession({initial}:{initial:DataGrid}){
 const [sheet,setSheet]=useState(()=>createSheet(initial)),[search,setSearch]=useState(""),[sort,setSort]=useState<Sort[]>([]),[filters,setFilters]=useState<Filter[]>([]),[page,setPage]=useState(0),[size,setSize]=useState(25),[widths,setWidths]=useState<Record<string,number>>({}),[error,setError]=useState("");
 const grid=useMemo(()=>materialize(sheet.current.base,sheet.current.calculated),[sheet.current]);
 const [filterColumn,setFilterColumn]=useState(initial.columns[0].id),[op,setOp]=useState<Filter["op"]>("contains"),[filterValue,setFilterValue]=useState("");
 const [group,setGroup]=useState(-1),[pivot,setPivot]=useState(-1);
 const rows=useMemo(()=>queryGrid(grid,search,filters,sort),[grid,search,filters,sort]);
 const pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(page,pages-1),visible=rows.slice(current*size,(current+1)*size);
 const numeric=grid.columns.findIndex(c=>c.kind==="number");
 function toggleSort(id:string,append:boolean){setSort(old=>{const s=old.find(x=>x.column===id);const next=s?.direction==="asc"?{column:id,direction:"desc" as const}:!s?{column:id,direction:"asc" as const}:null;return [...(append?old.filter(x=>x.column!==id):[]),...(next?[next]:[])];});setPage(0);}
 function update(row:string,col:number,raw:string){try{const c=grid.columns[col];const value:Cell=c.kind==="number"?(raw.trim()===""?null:Number(raw)):raw;const next=applyCommands(sheet,sheet.revision,[{kind:"edit",rowId:row,columnId:c.id,value}]);setSheet(next);setError("");}catch{setError("Invalid cell value");}}
 function addFilter(){const c=grid.columns.find(x=>x.id===filterColumn)!;const value=c.kind==="number"&&op!=="contains"?Number(filterValue):filterValue;if(typeof value==="number"&&(!filterValue.trim()||!Number.isFinite(value))){setError("Invalid filter");return;}if(filters.length>=10)return;setFilters([...filters,{column:filterColumn,op,value}]);setPage(0);setError("");}
 function download(){const csv=toCsv([grid.columns.map(c=>c.label),...rows.map(r=>r.cells.map(c=>c??""))]);const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="data.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const groups=group>=0?groupRows(rows,group):null;
 const cross=group>=0&&pivot>=0&&numeric>=0?pivotSum(rows,group,pivot,numeric):null;
 return <section style={{minWidth:0}}><h3>{grid.title}</h3>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><label>Search <input value={search} onChange={e=>{setSearch(e.target.value.slice(0,200));setPage(0);}}/></label><button type="button" onClick={download}>Export filtered CSV</button><button type="button" disabled={!sheet.past.length} onClick={()=>setSheet(s=>moveHistory(s,"undo"))}>Undo</button><button type="button" disabled={!sheet.future.length} onClick={()=>setSheet(s=>moveHistory(s,"redo"))}>Redo</button><button type="button" onClick={()=>{setSearch("");setSort([]);setFilters([]);setPage(0);}}>Reset view</button></div>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><select aria-label="Filter column" value={filterColumn} onChange={e=>setFilterColumn(e.target.value)}>{grid.columns.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select><select aria-label="Filter operation" value={op} onChange={e=>setOp(e.target.value as Filter["op"])}><option value="contains">Contains</option><option value="eq">Equals</option><option value="gte">At least</option><option value="lte">At most</option></select><input aria-label="Filter value" value={filterValue} onChange={e=>setFilterValue(e.target.value.slice(0,200))}/><button type="button" onClick={addFilter}>Add filter</button></div>
 {filters.map((f,i)=><button type="button" key={i} onClick={()=>{setFilters(old=>old.filter((_,j)=>i!==j));setPage(0);}}>{f.column} {f.op} {f.value} ×</button>)}
 <p role="status">{rows.length} / {grid.rows.length} rows. {error}</p>
 <div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",tableLayout:"fixed"}}><thead><tr>{grid.columns.map(c=><th key={c.id} scope="col" style={{width:widths[c.id]??140,minWidth:widths[c.id]??140}}><button type="button" onClick={e=>toggleSort(c.id,e.shiftKey)}>{c.label} {sort.find(s=>s.column===c.id)?.direction??""} {sort.findIndex(s=>s.column===c.id)>=0?sort.findIndex(s=>s.column===c.id)+1:""}</button><input type="range" min="80" max="400" value={widths[c.id]??140} aria-label={"Width "+c.label} onChange={e=>setWidths(old=>({...old,[c.id]:Number(e.target.value)}))}/></th>)}</tr></thead>
 <tbody>{visible.map(r=><tr key={r.id}>{r.cells.map((v,i)=><td key={grid.columns[i].id} style={{padding:4,overflowWrap:"anywhere",color:typeof v==="number"&&v<0?"#b91c1c":undefined}}>{grid.columns[i].editable?<CellEditor key={JSON.stringify(v)} value={v} label={grid.columns[i].label+" "+r.id} onSave={raw=>update(r.id,i,raw)}/>:String(v??"")}</td>)}</tr>)}</tbody></table></div>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} / {pages}</span><button type="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Next</button><select aria-label="Page size" value={size} onChange={e=>{setSize(Number(e.target.value));setPage(0);}}>{[10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></div>
 {numeric>=0&&<p>{grid.columns[numeric].label}: {JSON.stringify(stats(rows,numeric))}</p>}
 <label>Group <select value={group} onChange={e=>setGroup(Number(e.target.value))}><option value={-1}>None</option>{grid.columns.map((c,i)=><option key={c.id} value={i}>{c.label}</option>)}</select></label>
 <label>Pivot column <select value={pivot} onChange={e=>setPivot(Number(e.target.value))}><option value={-1}>None</option>{grid.columns.map((c,i)=><option key={c.id} value={i}>{c.label}</option>)}</select></label>
 {groups&&<details><summary>Groups</summary>{[...groups].slice(0,100).map(([k,v],i)=><p key={i}>{String(k??"Empty")}: {v.length}</p>)}</details>}
 {cross&&<details><summary>Pivot sums (first 100 groups and cells per group)</summary>{[...cross].slice(0,100).map(([k,v],i)=><div key={i}><strong>{String(k??"Empty")}</strong>{[...v].slice(0,100).map(([c,n],j)=><p key={j}>{String(c??"Empty")}: {n}</p>)}</div>)}</details>}
 <details><summary>History (revision {sheet.revision})</summary>{sheet.history.map(h=><p key={h.revision}>{h.revision}: {h.action}</p>)}</details>
 </section>;
}
function CellEditor({value,label,onSave}:{value:Cell;label:string;onSave:(raw:string)=>void}){const [draft,setDraft]=useState(String(value??""));return <input aria-label={label} value={draft} maxLength={4000} style={{width:"100%",boxSizing:"border-box"}} onChange={e=>setDraft(e.target.value)} onBlur={()=>{if(draft!==String(value??""))onSave(draft);}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>;}
