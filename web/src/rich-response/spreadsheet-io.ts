import {parseGrid,type DataGrid} from "./data-grid.ts";
import {toCsv} from "./advanced-math.ts";
export function parseCsv(text:string,delimiter:","|";"=","):string[][]{
 if(typeof text!=="string"||text.length>2_000_000||![";",","].includes(delimiter))throw new Error("CSV limit");
 if(text.startsWith("\uFEFF"))text=text.slice(1);
 const rows:string[][]=[];let row:string[]=[],field="",quoted=false,closed=false;
 const pushField=()=>{if(field.length>4000||row.length>=30)throw new Error("CSV field limit");row.push(field);field="";closed=false;};
 const pushRow=()=>{pushField();if(rows.length>=5001)throw new Error("CSV row limit");rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c===delimiter){pushField();continue;}
  if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;pushRow();continue;}
  if(closed)throw new Error("Unexpected text after quote");
  if(c==='"'){if(field.length)throw new Error("Unexpected quote");quoted=true;continue;}
  field+=c;
 }
 if(quoted)throw new Error("Unclosed quote");
 if(field.length||row.length||closed)pushRow();
 if(!rows.length||rows.some(r=>r.length!==rows[0].length)||rows.length*rows[0].length>50030)throw new Error("Invalid rectangular CSV");
 return rows;
}
export function csvToGrid(text:string,delimiter:","|";"=",",numericColumns:number[]=[]):DataGrid{
 const [header,...body]=parseCsv(text,delimiter);
 const numeric=new Set(numericColumns);
 if([...numeric].some(i=>!Number.isInteger(i)||i<0||i>=header.length))throw new Error("Invalid numeric column");
 const cols=header.map((label,i)=>({id:"c"+i,label:label||"Column "+(i+1),kind:numeric.has(i)?"number":"text",editable:true}));
 const rows=body.map((r,j)=>({id:"r"+j,cells:r.map((s,i)=>{if(!numeric.has(i))return s;if(!s.trim())return null;if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.trim()))throw new Error("Invalid numeric CSV cell");return Number(s);})}));
 return parseGrid({type:"data-grid",title:"Imported CSV",columns:cols,rows},v=>{if(typeof v!=="string"||v.length>4000)throw new Error("Invalid text");return v;});
}
export function exportGrid(grid:DataGrid,format:"csv"|"json"){return format==="json"?JSON.stringify(grid):toCsv([grid.columns.map(c=>c.label),...grid.rows.map(r=>r.cells.map(c=>c??""))]);}
