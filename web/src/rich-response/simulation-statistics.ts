const cap=20000;
function checked(values:number[]){if(!Array.isArray(values)||!values.length||values.length>cap||Array.from(values).some(v=>typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e15))throw new Error("Invalid sample");return values;}
export function quantile(sorted:number[],p:number){if(!sorted.length||!Number.isFinite(p)||p<0||p>1)throw new Error("Invalid quantile");const x=(sorted.length-1)*p,i=Math.floor(x);return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*(x-i);}
export function describeSample(sample:number[]){
 const values=checked(sample),sorted=[...values].sort((a,b)=>a-b);
 let mean=0,m2=0,n=0;for(const x of values){n++;const d=x-mean;mean+=d/n;m2+=d*(x-mean);}
 return {count:n,mean,variance:n>1?m2/(n-1):null,sd:n>1?Math.sqrt(Math.max(0,m2/(n-1))):null,min:sorted[0],max:sorted[n-1],p05:quantile(sorted,.05),median:quantile(sorted,.5),p95:quantile(sorted,.95)};
}
export function linearRegression(x:number[],y:number[]){
 checked(x);checked(y);if(x.length!==y.length||x.length<2)throw new Error("Unpaired samples");
 const mx=describeSample(x).mean,my=describeSample(y).mean;
 let xx=0,yy=0,xy=0;for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;xx+=a*a;yy+=b*b;xy+=a*b;}
 if(xx===0)throw new Error("Constant predictor");
 const slope=xy/xx,intercept=my-slope*mx;
 return {slope,intercept,rSquared:yy===0?null:Math.min(1,Math.max(0,xy*xy/(xx*yy))),count:x.length};
}
export function histogramSample(sample:number[],bins=12){
 const values=checked(sample);if(!Number.isInteger(bins)||bins<1||bins>50)throw new Error("Invalid bins");
 const min=Math.min(...values),max=Math.max(...values);
 if(min===max)return [{from:min,to:max,count:values.length}];
 const step=(max-min)/bins,counts=Array<number>(bins).fill(0);
 for(const x of values)counts[Math.min(bins-1,Math.max(0,Math.floor((x-min)/step)))]++;
 return counts.map((count,i)=>({from:min+i*step,to:i===bins-1?max:min+(i+1)*step,count}));
}
