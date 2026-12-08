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
function atlas(id,x,rows,firstColumnLeft=rows.map(()=>x[0])) {
  return freeze({id,src:`/companions/plush/${id}.png`,width:1086,height:1448,x:freeze(x),rows:freeze(rows.map(freeze)),firstColumnLeft:freeze(firstColumnLeft)});
}
export const ATLASES = freeze({
  '01-06-pastels':atlas('01-06-pastels',[130,366,598,833,1078],[[165,371],[381,589],[600,795],[807,981],[992,1203],[1214,1439]],[130,130,130,130,142,142]),
  '01-06-vivid':atlas('01-06-vivid',[130,366,598,833,1078],[[178,387],[396,617],[627,820],[830,1008],[1018,1218],[1228,1440]],[130,130,130,130,149,145]),
  '01-06-contrast':atlas('01-06-contrast',[147,384,619,847,1078],[[169,374],[383,588],[602,794],[804,983],[992,1199],[1209,1438]],[147,147,147,147,155,155]),
  '07-12-pastels':atlas('07-12-pastels',[172,396,619,845,1078],[[174,381],[389,591],[599,812],[820,1017],[1026,1229],[1237,1435]],[172,172,172,189,172,172]),
  '07-12-vivid':atlas('07-12-vivid',[159,389,617,845,1078],[[174,383],[391,600],[608,827],[835,1028],[1036,1235],[1242,1435]],[159,159,159,176,159,159]),
  '07-12-contrast':atlas('07-12-contrast',[142,377,609,841,1078],[[160,374],[382,601],[610,827],[835,1034],[1042,1250],[1258,1436]],[142,142,142,151,142,142]),
  '13-18-pastels':atlas('13-18-pastels',[167,390,614,840,1074],[[158,354],[362,571],[579,780],[787,993],[1000,1193],[1200,1428]]),
  '13-18-vivid':atlas('13-18-vivid',[164,382,610,839,1075],[[173,374],[381,590],[598,804],[812,1006],[1014,1204],[1212,1439]],[164,164,150,164,164,164]),
  '13-18-contrast':atlas('13-18-contrast',[174,393,618,840,1075],[[164,372],[380,590],[597,803],[810,1008],[1015,1209],[1216,1440]],[174,174,167,174,174,174]),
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
  const x=column===0?sheet.firstColumnLeft[index%6]:sheet.x[column],width=sheet.x[column+1]-x;
  return freeze({src:sheet.src,sheetId:sheet.id,viewBox:`${x} ${y0} ${width} ${y1-y0}`});
}
