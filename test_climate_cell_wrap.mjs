import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v22');
check(js.includes('Climate cell wrapping (v22)'),'updates entry');
check(css.includes('CLIMATE-CELL-WRAP-1'),'css layer present');
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const src=js.slice(js.indexOf('function climateToneCls'),js.indexOf('function marketClimateReading'));
const {climateDataCell}=new Function('esc',src+';return {climateDataCell};')(esc);
const obs=climateDataCell('Observed','Sun 27 Dec · 15:00–16:00 GMT+0','neutral');
check(obs.includes('cc-cell-wide'),'long Observed value gets wide cell: '+obs);
check((obs.match(/<b class=/g)||[]).length>=3,'date numbers colour-wrapped nested: '+obs);
const short=climateDataCell('Hourly RSI','54.3','good');
check(!short.includes('cc-cell-wide'),'short cell stays narrow: '+short);
const range=climateDataCell('Range','£0.091275 – £0.095161','neutral');
check(range.includes('cc-cell-wide'),'long Range value wide: '+range);
// cascade winners
const clean=css.replace(/\/\*[\s\S]*?\*\//g,''); const rules=[]; let order=0;
for(const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)){ if(m[1].trim().startsWith('@'))continue;
  for(const s of m[1].split(',')) rules.push({sel:s.trim(),body:m[2],order:order++}); }
function spec(sel){return [(sel.match(/#[\w-]+/g)||[]).length,(sel.match(/\.[\w-]+/g)||[]).length+(sel.match(/\[[^\]]*\]/g)||[]).length,(sel.match(/(^|[\s>+~])([a-z][\w-]*)/gi)||[]).length];}
function compOk(comp,node){ if(comp.includes(':not(')||comp.includes(':hover'))return false;
  const tag=(comp.match(/^[a-z][\w-]*/i)||[])[0]; if(tag&&tag.toLowerCase()!==node.tag)return false;
  for(const id of comp.match(/#[\w-]+/g)||[]) if(node.id!==id.slice(1))return false;
  for(const cl of comp.match(/\.[\w-]+/g)||[]) if(!node.classes.includes(cl.slice(1)))return false; return true; }
function matches(sel,chain){const parts=sel.replace(/\s*>\s*/g,' > ').split(/\s+/).filter(Boolean);let ci=chain.length-1;
  for(let i=parts.length-1;i>=0;i--){ if(parts[i]==='>'){i--;if(--ci<0||!compOk(parts[i],chain[ci]))return false;}
    else if(i===parts.length-1){if(!compOk(parts[i],chain[ci]))return false;}
    else{let found=false;while(--ci>=0){if(compOk(parts[i],chain[ci])){found=true;break;}}if(!found)return false;} } return true;}
function winner(chain,prop){let best=null;
  for(const r of rules){ if(!matches(r.sel,chain))continue;
    for(const d of r.body.split(';')){const i=d.indexOf(':');if(i<0)continue;
      if(d.slice(0,i).trim()!==prop)continue; const v=d.slice(i+1).trim();
      const cand={val:v.replace(/!important/,'').trim(),imp:/!important/.test(v),spec:spec(r.sel),order:r.order,sel:r.sel};
      if(!best||(cand.imp&&!best.imp)||(cand.imp===best.imp&&(cand.spec.join(',')>best.spec.join(',')||(cand.spec.join(',')===best.spec.join(',')&&cand.order>best.order))))best=cand; }} return best;}
const base=[{tag:'body',classes:['command-strip-mode']},{tag:'div',id:'main',classes:[]},{tag:'div',classes:['market-screen']},
 {tag:'div',classes:['market-climate-data','cc-cell-neutral','cc-cell-wide']}];
const nested=winner(base.concat([{tag:'b',classes:[]},{tag:'b',classes:['cc-m']}]),'display');
console.log('nested b display winner:',JSON.stringify(nested));
check(nested&&nested.val==='inline','nested colour b inline (no stacking), got '+(nested&&nested.val+' via '+nested.sel));
const direct=winner(base.concat([{tag:'b',classes:[]}]),'display');
check(direct&&direct.val==='block','direct value b block, got '+(direct&&direct.val));
const wrap=winner(base.concat([{tag:'b',classes:[]}]),'overflow-wrap');
check(wrap&&wrap.val==='break-word','overflow-wrap break-word not anywhere, got '+(wrap&&wrap.val));
const span=winner(base,'grid-column');
check(span&&span.val==='span 2','wide cell spans 2, got '+(span&&span.val));
console.log(`climate_cell_wrap: ${n-f}/${n} passed`);
if(f)process.exit(1);
