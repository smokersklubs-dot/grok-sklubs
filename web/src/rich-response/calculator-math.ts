export type BinaryOp="+"|"-"|"*"|"/"|"pow"|"min"|"max";
export type UnaryOp="abs"|"sqrt"|"log"|"exp"|"sin"|"cos"|"tan"|"round"|"floor"|"ceil";
export type Expr={kind:"number";value:number}|{kind:"ref";id:string}|{kind:"binary";op:BinaryOp;left:Expr;right:Expr}|{kind:"unary";op:UnaryOp;arg:Expr};
const binary:BinaryOp[]=["+","-","*","/","pow","min","max"];
const unary:UnaryOp[]=["abs","sqrt","log","exp","sin","cos","tan","round","floor","ceil"];
export const limit=1e15;
export function finite(v:unknown):v is number{return typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=limit;}
export function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid calculator object");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid calculator keys");return o;}
export function parseExpr(raw:unknown,ids:Set<string>):Expr{
 let count=0;
 function visit(v:unknown,depth:number):Expr{
  if(++count>96||depth>12||!v||typeof v!=="object")throw new Error("Expression limit");
  const kind=(v as Record<string,unknown>).kind;
  if(kind==="number"){const o=exact(v,["kind","value"]);if(!finite(o.value))throw new Error("Invalid literal");return {kind,value:o.value};}
  if(kind==="ref"){const o=exact(v,["kind","id"]);if(typeof o.id!=="string"||!ids.has(o.id))throw new Error("Unknown reference");return {kind,id:o.id};}
  if(kind==="binary"){const o=exact(v,["kind","op","left","right"]);if(!binary.includes(o.op as BinaryOp))throw new Error("Unknown operator");return {kind,op:o.op as BinaryOp,left:visit(o.left,depth+1),right:visit(o.right,depth+1)};}
  if(kind==="unary"){const o=exact(v,["kind","op","arg"]);if(!unary.includes(o.op as UnaryOp))throw new Error("Unknown function");return {kind,op:o.op as UnaryOp,arg:visit(o.arg,depth+1)};}
  throw new Error("Unknown expression");
 }return visit(raw,1);
}
export function evaluate(expr:Expr,values:ReadonlyMap<string,number|null>):number|null{
 if(expr.kind==="number")return expr.value;
 if(expr.kind==="ref")return values.get(expr.id)??null;
 let n:number;
 if(expr.kind==="unary"){
  const a=evaluate(expr.arg,values);if(a===null)return null;
  switch(expr.op){case "abs":n=Math.abs(a);break;case "sqrt":n=Math.sqrt(a);break;case "log":n=Math.log(a);break;case "exp":n=Math.exp(a);break;case "sin":n=Math.sin(a);break;case "cos":n=Math.cos(a);break;case "tan":if(Math.abs(Math.cos(a))<1e-12)return null;n=Math.tan(a);break;case "round":n=Math.round(a);break;case "floor":n=Math.floor(a);break;case "ceil":n=Math.ceil(a);break;}
 }else{
  const a=evaluate(expr.left,values),b=evaluate(expr.right,values);if(a===null||b===null)return null;
  switch(expr.op){case "+":n=a+b;break;case "-":n=a-b;break;case "*":n=a*b;break;case "/":if(b===0)return null;n=a/b;break;case "pow":n=Math.pow(a,b);break;case "min":n=Math.min(a,b);break;case "max":n=Math.max(a,b);break;}
 }
 return finite(n)?n:null;
}
export function describeExpr(e:Expr):string{
 if(e.kind==="number")return String(e.value);
 if(e.kind==="ref")return e.id;
 if(e.kind==="unary")return e.op+"("+describeExpr(e.arg)+")";
 return ["min","max","pow"].includes(e.op)?e.op+"("+describeExpr(e.left)+", "+describeExpr(e.right)+")":"("+describeExpr(e.left)+" "+e.op+" "+describeExpr(e.right)+")";
}
