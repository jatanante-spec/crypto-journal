import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v20');
check(js.includes('Climate colour inside (v20)'),'updates entry');
check(css.includes('CLIMATE-COLOUR-INSIDE-1'),'css layer present');
// every expansion path colour-coded
for(const frag of [
 "climateColourText(r.prose,r.tone)",
 "climateColourText(r.detail,r.tone)",
 "climateDataCell(n[0], n[1], r.tone)",
 "climateColourText(legend,'neutral')",
 "climateColourText(methodObserved,tone)",
 "climateDataCell('Continuation',c1,tone)",
]) check(js.includes(frag),'path: '+frag);
check(!js.includes("esc(r.prose)"),'no plain prose expansion left');
check(!js.includes("climateDataCell(n[0], n[1])"),'no untoned data cells left');
// extract + run the colour functions
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const src=js.slice(js.indexOf('function climateToneCls'),js.indexOf('function marketClimateReading'));
const {climateColourText,climateDataCell}=new Function('esc',src+';return {climateColourText,climateDataCell};')(esc);
const good=climateColourText('Higher low retained. RSI 54.3, reference £0.093154.','good');
check(good.includes('cc-g')&&good.includes('>54.3<')&&good.includes('£0.093154'),'good numbers/prices green: '+good);
const parts=climateColourText('OCEAN daily UP · 4-hour DOWN · BTC flat','neutral');
check(parts.includes('cc-g">UP')&&parts.includes('cc-r">DOWN')&&parts.includes('cc-m">flat'),'UP/DOWN/flat per part: '+parts);
const unk=climateColourText('Unknown · validated hourly volume unavailable','unknown');
check(unk.includes('cc-m'),'unknown muted: '+unk);
const mid=climateColourText('Quiet · 0.47× median, near high 94.8%','mid');
check(mid.includes('cc-a'),'mid amber: '+mid);
const cell=climateDataCell('Hourly RSI','54.3','good');
check(cell.includes('cc-cell-good')&&cell.includes('cc-g'),'data cell toned: '+cell);
const ucell=climateDataCell('Source','Unknown','good');
check(ucell.includes('cc-cell-unknown'),'unknown cell muted even in good reading: '+ucell);
check(!climateColourText('<b>54</b>','good').includes('<b>54</b>'),'escapes html');
// cascade: cc-g inside drawer must win colour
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
const chain=[{tag:'body',classes:['command-strip-mode']},{tag:'div',id:'main',classes:[]},{tag:'div',classes:['market-screen']},
 {tag:'section',classes:['market-climate']},{tag:'div',classes:['climate-pn-drawer','climate-tone-good']},
 {tag:'p',classes:['cc-prose']},{tag:'b',classes:['cc-g']}];
const w=winner(chain,'color');
console.log('cascade cc-g colour winner:',JSON.stringify(w));
check(w&&w.val==='var(--green)','cc-g colour wins cascade, got '+(w&&w.val+' via '+w.sel));
const cellChain=chain.slice(0,5).concat([{tag:'div',classes:['market-climate-data','cc-cell-bad']}]);
const bw=winner(cellChain,'border-left-color');
console.log('cascade cell border winner:',JSON.stringify(bw));
check(bw&&bw.val==='var(--red)','cc-cell-bad border wins, got '+(bw&&bw.val));
console.log(`climate_colour_inside: ${n-f}/${n} passed`);
if(f)process.exit(1);
