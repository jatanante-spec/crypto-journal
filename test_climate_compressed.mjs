import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v24 · 27 Dec 2026'"),'version v18');
check(js.includes('Climate compressed (v18)'),'updates entry');
check(css.includes('CLIMATE-COMPRESSED-1'),'layer present');
const clean=css.replace(/\/\*[\s\S]*?\*\//g,'');
const rules=[]; let order=0;
for(const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  if(m[1].trim().startsWith('@')) continue;
  for(const s of m[1].split(',')) rules.push({sel:s.trim(),body:m[2],order:order++});
}
function specificity(sel){let a=0,b=0,c=0;
  a+=(sel.match(/#[\w-]+/g)||[]).length;
  b+=(sel.match(/\.[\w-]+/g)||[]).length+(sel.match(/\[[^\]]*\]/g)||[]).length+(sel.match(/:(?!:)[\w-]+/g)||[]).length;
  c+=(sel.match(/(^|[\s>+~])([a-z][\w-]*)/gi)||[]).length+(sel.match(/::[\w-]+/g)||[]).length;
  return [a,b,c];}
function compoundMatches(comp,node){
  if(comp.includes(':not(')||comp.includes(':hover')||comp.includes(':focus')) return false;
  const tag=(comp.match(/^[a-z][\w-]*/i)||[])[0];
  if(tag && tag.toLowerCase()!==node.tag) return false;
  for(const id of comp.match(/#[\w-]+/g)||[]) if(node.id!==id.slice(1)) return false;
  for(const cl of comp.match(/\.[\w-]+/g)||[]) if(!node.classes.includes(cl.slice(1))) return false;
  return true;}
function selectorMatches(sel,chain){
  const parts=sel.replace(/\s*>\s*/g,' > ').split(/\s+/).filter(Boolean);
  let ci=chain.length-1;
  for(let i=parts.length-1;i>=0;i--){
    if(parts[i]==='>'){ i--; if(--ci<0||!compoundMatches(parts[i],chain[ci])) return false; }
    else if(i===parts.length-1){ if(!compoundMatches(parts[i],chain[ci])) return false; }
    else { let found=false; while(--ci>=0){ if(compoundMatches(parts[i],chain[ci])){found=true;break;} } if(!found) return false; }
  } return true;}
function winner(chain,prop){let best=null;
  for(const r of rules){ if(!selectorMatches(r.sel,chain)) continue;
    for(const d of r.body.split(';')){ const i=d.indexOf(':'); if(i<0) continue;
      const p=d.slice(0,i).trim(), v=d.slice(i+1).trim(), decls=[];
      if(p===prop) decls.push(v);
      if(p==='padding'&&prop==='padding-top') decls.push(v.split(/\s+/)[0]);
      if(p==='margin'&&(prop==='margin-top')) decls.push(v.split(/\s+/)[0]);
      for(const val of decls){
        const cand={val:val.replace(/!important/,'').trim(),imp:/!important/.test(v),spec:specificity(r.sel),order:r.order,sel:r.sel};
        if(!best||(cand.imp&&!best.imp)||(cand.imp===best.imp&&(cand.spec.join(',')>best.spec.join(',')||(cand.spec.join(',')===best.spec.join(',')&&cand.order>best.order)))) best=cand;
      }}} return best;}
const body={tag:'body',classes:['command-strip-mode']},main={tag:'div',id:'main',classes:[]},
screen={tag:'div',classes:['market-screen']},clim={tag:'section',classes:['market-climate','climate-unknown']};
const cell=[body,main,screen,clim,{tag:'div',classes:['climate-layout','climate-layout-panel']},{tag:'div',classes:['climate-pn']},{tag:'div',classes:['climate-pn-grid']},{tag:'div',classes:['climate-pn-cell','climate-tone-unknown']}];
const tile=[body,main,screen,clim,{tag:'div',classes:['climate-layout','climate-layout-band']},{tag:'div',classes:['climate-grid']},{tag:'details',classes:['climate-tile','climate-tile-band','climate-tone-mid']},{tag:'summary',classes:[]}];
const cases=[
 ['pn-cell min-height',winner(cell,'min-height'),'0'],
 ['pn-cell padding-top',winner(cell,'padding-top'),'3px'],
 ['tile summary min-height',winner(tile,'min-height'),'0'],
 ['tile summary padding-top',winner(tile,'padding-top'),'3px'],
 ['climate padding-top',winner([body,main,screen,clim],'padding-top'),'4px'],
];
console.log('cascade winners:',JSON.stringify(cases.map(c=>[c[0],c[1]&&c[1].val,c[1]&&c[1].sel])));
for(const [name,w,want] of cases) check(w&&w.val===want,name+' winner '+want+', got '+(w&&w.val+' via '+w.sel));
check(css.includes('.climate-tone-good .climate-val{color:var(--green)}'),'value colour good kept');
check(css.includes('climate-pn-drawer.climate-tone-good{border-left-color:var(--green)!important}'),'drawer tone rule');
console.log(`climate_compressed: ${n-f}/${n} passed`);
if(f)process.exit(1);
