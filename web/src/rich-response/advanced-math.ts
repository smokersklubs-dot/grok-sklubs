// Pure helpers; inputs must have passed advanced-chart validation.
export function histogram(values:number[], bins=10){
 if(!values.length||!Number.isInteger(bins)||bins<1||bins>50||values.some(v=>!Number.isFinite(v)))throw new Error("Invalid histogram");
 const min=Math.min(...values),max=Math.max(...values);
 if(min===max)return [{min,max,count:values.length}];
 const width=(max-min)/bins;
 const result=Array.from({length:bins},(_,i)=>({min:min+i*width,max:i===bins-1?max:min+(i+1)*width,count:0}));
 for(const v of values)result[Math.min(bins-1,Math.floor((v-min)/width))].count++;
 return result;
}
export function waterfall(values:number[]){
 let total=0;return values.map(value=>{const start=total;total+=value;return {start,end:total};});
}
export function gaugeFraction(value:number,min:number,max:number){
 if(![value,min,max].every(Number.isFinite)||min>=max||value<min||value>max)throw new Error("Invalid gauge");
 return (value-min)/(max-min);
}
export function bubbleRadius(value:number,max:number,maxRadius=20){
 if(!Number.isFinite(value)||!Number.isFinite(max)||value<0||max<value||maxRadius<0||!Number.isFinite(maxRadius))throw new Error("Invalid bubble");
 return max===0?0:Math.sqrt(value/max)*maxRadius;
}
export function csvCell(value:string|number){
 let s=String(value);
 // Protect spreadsheet imports from formula injection, including leading whitespace.
 if(typeof value==="string"&&/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
export function toCsv(rows:(string|number)[][]){return rows.map(r=>r.map(csvCell).join(",")).join("\r\n");}
