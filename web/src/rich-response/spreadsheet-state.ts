import {editCell,type DataGrid,type Cell} from "./data-grid.ts";
import {materialize,type CalculatedColumn} from "./spreadsheet-formula.ts";
export type Snapshot={base:DataGrid;calculated:CalculatedColumn[]};
export type SheetState={revision:number;current:Snapshot;past:Snapshot[];future:Snapshot[];history:{revision:number;action:string}[]};
export type SheetCommand={kind:"edit";rowId:string;columnId:string;value:Cell}|{kind:"add-calculated";definition:CalculatedColumn};
export function createSheet(base:DataGrid):SheetState{return {revision:0,current:{base,calculated:[]},past:[],future:[],history:[]};}
export function previewCommands(state:SheetState,expectedRevision:number,commands:SheetCommand[]):Snapshot{
 if(state.revision!==expectedRevision)throw new Error("Revision conflict");
 if(!Array.isArray(commands)||!commands.length||commands.length>50)throw new Error("Invalid commands");
 let next=state.current;
 for(const c of commands){
  if(c.kind==="edit"){next={...next,base:editCell(next.base,c.rowId,c.columnId,c.value)};}
  else if(c.kind==="add-calculated"){next={...next,calculated:[...next.calculated,c.definition]};}
  else throw new Error("Unknown command");
 }
 materialize(next.base,next.calculated);
 return next;
}
export function applyCommands(state:SheetState,expectedRevision:number,commands:SheetCommand[]):SheetState{
 const current=previewCommands(state,expectedRevision,commands),revision=state.revision+1;
 return {revision,current,past:[...state.past,state.current].slice(-20),future:[],history:[...state.history,{revision,action:"apply "+commands.length+" commands"}].slice(-100)};
}
export function moveHistory(state:SheetState,direction:"undo"|"redo"):SheetState{
 const undo=direction==="undo",source=undo?state.past:state.future;if(!source.length)return state;
 const current=source[source.length-1],revision=state.revision+1;
 return {revision,current,past:undo?source.slice(0,-1):[...state.past,state.current].slice(-20),future:undo?[...state.future,state.current].slice(-20):source.slice(0,-1),history:[...state.history,{revision,action:direction}].slice(-100)};
}
