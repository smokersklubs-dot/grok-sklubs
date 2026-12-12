import {parseCalculator,type CalculatorBlock} from "./calculator-contract.ts";
import type {Expr} from "./calculator-math.ts";
const num=(value:number):Expr=>({kind:"number",value});
const ref=(id:string):Expr=>({kind:"ref",id});
const bin=(op:"+"|"-"|"*"|"/"|"pow",left:Expr,right:Expr):Expr=>({kind:"binary",op,left,right});
const variable=(id:string,label:string,unit:string,min:number,max:number,step:number,initial:number)=>({id,label,unit,min,max,step,initial});
const output=(id:string,label:string,unit:string,formula:Expr,digits=2)=>({id,label,unit,formula,digits});
export type PresetId="commercial-margin"|"compound-growth"|"independent-events";
export function calculatorPreset(id:PresetId):CalculatorBlock{
 let spec:unknown;
 switch(id){
 case "commercial-margin":spec={type:"simulator",title:"Commercial margin",description:"Illustrative gross margin before tax and other overhead.",variables:[variable("qty","Quantity","units",1,10000,1,1000),variable("price","Sale price","EUR",0,100,0.01,2),variable("cost","Unit cost","EUR",0,100,0.01,1),variable("fixed","Fixed costs","EUR",0,10000,1,100)],outputs:[output("revenue","Revenue","EUR",bin("*",ref("qty"),ref("price"))),output("profit","Gross contribution","EUR",bin("-",bin("*",ref("qty"),bin("-",ref("price"),ref("cost"))),ref("fixed"))),output("margin","Margin","%",bin("*",num(100),bin("/",ref("profit"),ref("revenue"))))],sweep:"qty"};break;
 case "compound-growth":spec={type:"simulator",title:"Compound growth",description:"Constant annual rate assumption, no contributions, fees, tax or inflation. Not a forecast.",variables:[variable("principal","Starting amount","EUR",0,1000000,100,10000),variable("rate","Annual rate","%",-50,50,.1,3),variable("years","Years","years",0,30,1,10)],outputs:[output("balance","Final amount","EUR",bin("*",ref("principal"),bin("pow",bin("+",num(1),bin("/",ref("rate"),num(100))),ref("years"))))],sweep:"years"};break;
 case "independent-events":spec={type:"calculator",title:"Independent events",description:"Assumes independent events with the same probability and an integer number of trials.",variables:[variable("prob","Probability per trial","%",0,100,1,20),variable("trials","Trials","",1,100,1,5)],outputs:[output("atleast","At least one success","%",bin("*",num(100),bin("-",num(1),bin("pow",bin("-",num(1),bin("/",ref("prob"),num(100))),ref("trials")))))],sweep:null};break;
 default:throw new Error("Unknown preset");
 }
 return parseCalculator(spec,v=>{if(typeof v!=="string")throw new Error("Invalid text");return v;});
}
const units={m:{dimension:"length",scale:1,offset:0},cm:{dimension:"length",scale:.01,offset:0},mm:{dimension:"length",scale:.001,offset:0},km:{dimension:"length",scale:1000,offset:0},in:{dimension:"length",scale:.0254,offset:0},kg:{dimension:"mass",scale:1,offset:0},g:{dimension:"mass",scale:.001,offset:0},lb:{dimension:"mass",scale:.45359237,offset:0},C:{dimension:"temperature",scale:1,offset:273.15},K:{dimension:"temperature",scale:1,offset:0},F:{dimension:"temperature",scale:5/9,offset:273.15-32*5/9}} as const;
export type Unit=keyof typeof units;
export function convertUnit(value:number,from:Unit,to:Unit){
 if(!Object.hasOwn(units,from)||!Object.hasOwn(units,to)||!Number.isFinite(value))throw new Error("Invalid conversion");
 const a=units[from],b=units[to];if(a.dimension!==b.dimension)throw new Error("Incompatible units");
 const base=value*a.scale+a.offset;if(a.dimension==="temperature"&&base<0)throw new Error("Below absolute zero");
 const result=(base-b.offset)/b.scale;if(!Number.isFinite(result))throw new Error("Conversion overflow");return result;
}
