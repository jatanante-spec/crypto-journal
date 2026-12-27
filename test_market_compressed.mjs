import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v16 · 27 Dec 2026'"),'version v16');
const layer=css.split('MARKET-COMPRESSED-1')[1]||'';
check(layer.length>0,'compressed layer present');
check(layer.includes('.mt-row summary{padding:3px 2px;min-height:0'),'row padding/min-height compressed');
check(layer.includes('.mt-sec{margin:8px 0 1px}'),'section margin halved');
check(layer.includes('.market-screen .mt-row{margin:0!important}'),'global details margin overridden');
check(!/font-size/.test(layer),'text size unchanged in compressed layer');
check(css.includes('.mt-lab{flex:1;min-width:0;color:var(--text);font-size:13px}'),'label font-size kept');
check(css.includes('.mt-val{font-size:14px'),'value font-size kept');
// compressed layer is last mt rule so it wins
check(css.lastIndexOf('.mt-row summary')>css.indexOf('MARKET-ONEPAGE-1'),'compressed wins over onepage');
check(js.includes('Market compressed (v16)'),'updates entry');
console.log(`market_compressed: ${n-f}/${n} passed`);
if(f)process.exit(1);
