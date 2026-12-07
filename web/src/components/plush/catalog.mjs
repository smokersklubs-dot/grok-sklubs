/** The approved illustrated collection. Images are immutable; SVG windows select a variant. */
const freeze = value => Object.freeze(value);
export const SHAPES = freeze([
  'Boule','Poire','Cube','Nuage','Capsule','Haricot','Cœur','Étoile','Lune',
  'Triangle','Trèfle','Galet','Champignon','Éclair','Anneau','Losange','Fantôme','Flamme',
].map((name,index) => freeze({id:String(index+1).padStart(2,'0'),name,labelKey:`plush.shape.${String(index+1).padStart(2,'0')}`})));
export const PALETTES = freeze(['pastels','vivid','contrast'].map(id => freeze({id,labelKey:`plush.palette.${id}`})));
export const COLORS = freeze([
  ['violet','#B57AE5','pastels'],['mint','#90DFB8','pastels'],['sky','#88C5F3','pastels'],['rose','#F68FB6','pastels'],
  ['cherry','#C9364C','vivid'],['orange','#F4913D','vivid'],['sun','#F4D253','vivid'],['emerald','#269C6A','vivid'],
  ['turquoise','#43CFC9','contrast'],['midnight','#253A68','contrast'],['pearl','#F4F2EE','contrast'],['charcoal','#35363B','contrast'],
].map(([id,hex,family]) => freeze({id,hex,family,labelKey:`plush.color.${id}`})));
export const DEFAULT_SELECTION = freeze({shapeId:'01',colorId:'violet'});

// Rectangles exclude the sheet headings, row names and dividers without editing the original art.
function atlas(id,x,rows) {
  return freeze({id,src:`/companions/plush/${id}.png`,width:1086,height:1448,x:freeze(x),rows:freeze(rows.map(freeze))});
}
export const ATLASES = freeze({
  '01-06-pastels':atlas('01-06-pastels',[132,366,599,832,1078],[[170,371],[382,588],[601,794],[810,980],[994,1201],[1219,1437]]),
  '01-06-vivid':atlas('01-06-vivid',[142,376,609,840,1078],[[179,384],[400,587],[601,786],[805,972],[987,1217],[1229,1437]]),
  '01-06-contrast':atlas('01-06-contrast',[151,377,606,832,1078],[[174,374],[389,585],[602,790],[803,979],[990,1200],[1215,1435]]),
  '07-12-pastels':atlas('07-12-pastels',[177,401,625,849,1078],[[176,380],[392,589],[602,811],[825,1016],[1032,1207],[1233,1428]]),
  '07-12-vivid':atlas('07-12-vivid',[166,395,625,847,1078],[[181,382],[394,602],[615,824],[837,1024],[1040,1232],[1246,1428]]),
  '07-12-contrast':atlas('07-12-contrast',[169,398,626,851,1078],[[171,372],[385,599],[612,811],[825,1020],[1033,1223],[1237,1433]]),
  '13-18-pastels':atlas('13-18-pastels',[172,396,622,846,1078],[[168,353],[365,568],[583,778],[791,991],[1003,1190],[1204,1410]]),
  '13-18-vivid':atlas('13-18-vivid',[171,398,625,849,1078],[[175,372],[384,588],[600,801],[815,1005],[1020,1209],[1220,1425]]),
  '13-18-contrast':atlas('13-18-contrast',[174,398,624,849,1078],[[170,370],[383,588],[600,799],[811,996],[1009,1205],[1217,1438]]),
});
const shapeIds = new Set(SHAPES.map(s => s.id));
const colorIds = new Set(COLORS.map(c => c.id));
export function validateSelection(value) {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    Object.keys(value).length!==2 || !Object.hasOwn(value,'shapeId') || !Object.hasOwn(value,'colorId') ||
    !shapeIds.has(value.shapeId) || !colorIds.has(value.colorId)) throw new TypeError('Invalid plush selection');
  return freeze({shapeId:value.shapeId,colorId:value.colorId});
}
export const VARIANTS = freeze(SHAPES.flatMap(shape => COLORS.map(color => freeze({shapeId:shape.id,colorId:color.id}))));
export function getPlushSprite(value) {
  const selection=validateSelection(value);
  const index=Number(selection.shapeId)-1;
  const group=['01-06','07-12','13-18'][Math.floor(index/6)];
  const colorIndex=COLORS.findIndex(c => c.id===selection.colorId);
  const color=COLORS[colorIndex];
  const sheet=ATLASES[`${group}-${color.family}`];
  const column=colorIndex%4;
  const [y0,y1]=sheet.rows[index%6];
  const x=sheet.x[column],width=sheet.x[column+1]-x;
  return freeze({src:sheet.src,sheetId:sheet.id,viewBox:`${x} ${y0} ${width} ${y1-y0}`});
}
