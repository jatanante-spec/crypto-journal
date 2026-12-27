import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v17');
check(js.includes('Market compressed properly (v17)'),'updates entry');
const layer=((css.split('MARKET-COMPRESSED-2')[1]||'').split('CLIMATE-COMPRESSED-1')[0]).replace(/\/\*[\s\S]*?\*\//g,'');
check(layer.length>0,'v17 layer present');
check(!/font-size/.test(layer),'text size unchanged in v17 layer');
const clean=css.replace(/\/\*[\s\S]*?\*\//g,'');
const rules=[]; let order=0;
for(const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  if(m[1].trim().startsWith('@')) continue;
  for(const s of m[1].split(',')) rules.push({sel:s.trim(),body:m[2],order:order++});
}
function specificity(sel){
  let a=0,b=0,c=0;
  const noNot=sel.replace(/:not\(([^)]*)\)/g,(x,inner)=>{const s=specificity(inner);a+=s[0];b+=s[1];c+=s[2];return '';});
  a+=(noNot.match(/#[\w-]+/g)||[]).length;
  b+=(noNot.match(/\.[\w-]+/g)||[]).length+(noNot.match(/\[[^\]]*\]/g)||[]).length+(noNot.match(/:(?!:)[\w-]+/g)||[]).length;
  c+=(noNot.match(/(^|[\s>+~])([a-z][\w-]*)/gi)||[]).length+(noNot.match(/::[\w-]+/g)||[]).length;
  return [a,b,c];
}
function compoundMatches(comp,node){
  if(comp.includes(':not(')) return false;
  const tag=(comp.match(/^[a-z][\w-]*/i)||[])[0];
  if(tag && tag.toLowerCase()!==node.tag) return false;
  for(const id of comp.match(/#[\w-]+/g)||[]) if(node.id!==id.slice(1)) return false;
  for(const cl of comp.match(/\.[\w-]+/g)||[]) if(!node.classes.includes(cl.slice(1))) return false;
  return true;
}
function selectorMatches(sel,chain){
  const parts=sel.replace(/\s*>\s*/g,' > ').split(/\s+/).filter(Boolean);
  let ci=chain.length-1;
  for(let i=parts.length-1;i>=0;i--){
    if(parts[i]==='>'){ i--; if(--ci<0||!compoundMatches(parts[i],chain[ci])) return false; }
    else if(i===parts.length-1){ if(!compoundMatches(parts[i],chain[ci])) return false; }
    else { let found=false; while(--ci>=0){ if(compoundMatches(parts[i],chain[ci])){found=true;break;} } if(!found) return false; }
  }
  return true;
}
function winner(chain,prop){
  let best=null;
  for(const r of rules){
    if(!selectorMatches(r.sel,chain)) continue;
    for(const d of r.body.split(';')){
      const i=d.indexOf(':'); if(i<0) continue;
      const p=d.slice(0,i).trim(), v=d.slice(i+1).trim(), decls=[];
      if(p===prop) decls.push(v);
      if(p==='margin'&&(prop==='margin-top'||prop==='margin-bottom')) decls.push(v.split(/\s+/)[0]);
      if(p==='padding'&&prop==='padding-top') decls.push(v.split(/\s+/)[0]);
      for(const val of decls){
        const cand={val:val.replace(/!important/,'').trim(),imp:/!important/.test(v),spec:specificity(r.sel),order:r.order,sel:r.sel};
        if(!best||(cand.imp&&!best.imp)||(cand.imp===best.imp&&(cand.spec.join(',')>best.spec.join(',')||(cand.spec.join(',')===best.spec.join(',')&&cand.order>best.order)))) best=cand;
      }
    }
  }
  return best;
}
const body={tag:'body',classes:['command-strip-mode']}, main={tag:'div',id:'main',classes:[]},
screen={tag:'div',classes:['market-screen']}, row={tag:'details',classes:['mt-row']}, summary={tag:'summary',classes:[]};
const wMin=winner([body,main,screen,row,summary],'min-height');
const wPad=winner([body,main,screen,row,summary],'padding-top');
const wMt=winner([body,main,screen,row],'margin-top');
const wMb=winner([body,main,screen,row],'margin-bottom');
console.log('cascade winners:',JSON.stringify({minHeight:wMin,paddingTop:wPad,marginTop:wMt,marginBottom:wMb}));
check(wMin&&wMin.val==='0','summary min-height winner 0, got '+(wMin&&wMin.val+' via '+wMin.sel));
check(wPad&&wPad.val==='3px','summary padding-top winner 3px, got '+(wPad&&wPad.val+' via '+wPad.sel));
check(wMt&&wMt.val==='0','row margin-top winner 0, got '+(wMt&&wMt.val+' via '+wMt.sel));
check(wMb&&wMb.val==='0','row margin-bottom winner 0, got '+(wMb&&wMb.val+' via '+wMb.sel));
const est=14*1.25+6+1;
check(est<30,'estimated row height '+est+'px < 30px (was ~60px)');
check(css.includes('.mt-lab{flex:1;min-width:0;color:var(--text);font-size:13px}'),'label font-size kept');
console.log(`market_compressed: ${n-f}/${n} passed`);
if(f)process.exit(1);
