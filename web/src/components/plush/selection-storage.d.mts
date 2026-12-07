import type {PlushSelection} from './catalog.mjs';
export interface PlushStorage {getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void;removeItem:(key:string)=>void}
export const MAX_SELECTION_BYTES:number;
export function selectionKey(accountId:string,botId:string):string;
export function readPlushSelection(storage:PlushStorage,accountId:string,botId:string):Readonly<PlushSelection>|null;
export function writePlushSelection(storage:PlushStorage,accountId:string,botId:string,value:unknown):Readonly<PlushSelection>;
export function clearPlushSelection(storage:PlushStorage,accountId:string,botId:string):void;
