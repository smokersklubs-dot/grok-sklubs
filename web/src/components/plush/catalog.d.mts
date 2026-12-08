export interface PlushSelection {shapeId:string; colorId:string}
export interface PlushShape {id:string; name:string; labelKey:string}
export interface PlushColor {id:string; hex:string; family:string; labelKey:string}
export interface PlushAtlas {id:string; src:string; width:number; height:number; x:readonly number[]; rows:readonly (readonly number[])[]; firstColumnLeft:readonly number[]}
export const SHAPES:readonly PlushShape[];
export const COLORS:readonly PlushColor[];
export const PALETTES:readonly {id:string;labelKey:string}[];
export const DEFAULT_SELECTION:Readonly<PlushSelection>;
export const VARIANTS:readonly Readonly<PlushSelection>[];
export const ATLASES:Readonly<Record<string,PlushAtlas>>;
export function validateSelection(value:unknown):Readonly<PlushSelection>;
export function getPlushSprite(selection:PlushSelection):Readonly<{src:string;sheetId:string;viewBox:string}>;
