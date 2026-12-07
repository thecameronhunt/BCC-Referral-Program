import fs from 'node:fs';
import path from 'node:path';
const root=new URL('../',import.meta.url),dir=new URL('dist/',root);fs.mkdirSync(dir,{recursive:true});
const read=p=>fs.readFileSync(new URL(p,root),'utf8'), write=(p,s)=>fs.writeFileSync(new URL(p,dir),s);
const portal=read('web/portal.html'),i=portal.lastIndexOf('<script>'),b=portal.slice(0,i),script=portal.slice(i+8,portal.lastIndexOf('</script>'));
const header='<script>(()=>{function mount(){if(!/^\\/referral-league\\/?$/.test(location.pathname)||document.getElementById("bcc-league"))return;const target=document.querySelector("main article")||document.querySelector("main");if(!target)return;const el=document.createElement("div");el.innerHTML='+JSON.stringify(b).replace(/</g,'\\u003c')+';target.replaceChildren(el);'+script+'}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount()})();</script>';
Function(header.slice(8,-9));write('page-header.txt',header);
write('edge.ts',read('supabase/functions/referral/league.mjs').replace(/^export /gm,'')+'\n'+read('supabase/functions/referral/index.ts').replace(/^import .*$/m,''));

