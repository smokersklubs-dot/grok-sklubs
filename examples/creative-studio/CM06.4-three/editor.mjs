import {parseLevel,demoRows} from './rules.mjs';
import {generateWorld} from './world.mjs';
let rows=[...demoRows];const map=document.querySelector('#map'),status=document.querySelector('#status'),tile=document.querySelector('#tile');
function validation(){try{parseLevel(rows);status.textContent='Monde réalisable';return true;}catch(e){status.textContent='Brouillon invalide : '+e.message;return false;}}
function render(){map.style.gridTemplateColumns='repeat('+rows[0].length+',1fr)';map.replaceChildren();rows.forEach((row,z)=>[...row].forEach((value,x)=>{const b=document.createElement('button');b.textContent=value;b.dataset.tile=value;b.setAttribute('aria-label','Case '+x+', '+z+' : '+value);b.onclick=()=>{rows[z]=rows[z].slice(0,x)+tile.value+rows[z].slice(x+1);b.textContent=tile.value;b.dataset.tile=tile.value;b.setAttribute('aria-label','Case '+x+', '+z+' : '+tile.value);validation();};map.append(b);}));validation();}
document.querySelector('#generate').onclick=()=>{try{rows=generateWorld(Number(document.querySelector('#seed').value));render();}catch(e){status.textContent=e.message;}};
document.querySelector('#reset').onclick=()=>{rows=[...demoRows];render();};
document.querySelector('#apply').onclick=()=>{if(validation())try{sessionStorage.setItem('cm064-world',JSON.stringify(rows));location.href='./index.html';}catch(e){status.textContent=e.message;}};
document.querySelector('#download').onclick=()=>{if(!validation())return;const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,rows},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sklubot-world.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};render();
