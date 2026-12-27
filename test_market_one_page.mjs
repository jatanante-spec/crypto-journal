import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v21 · 27 Dec 2026'"),'version v15');
check(js.includes('MARKET-ONEPAGE-1'),'onepage marker');
// rows, not boxes
check(js.includes('<details class="mt-row">'),'row markup');
check(!js.includes('class="mt-cell"'),'no mt-cell boxes in JS');
check(css.includes('.mt-stats{display:block'),'stats not grid');
check(css.includes('.mt-row{border-top:1px solid var(--line)}'),'row divider only');
check(!/\.mt-row\{[^}]*background/.test(css.split('MARKET-ONEPAGE-1')[1]||''),'row no background box');
check(css.includes('.market-screen .cd-card,.market-screen .cd-fold{border:0!important;background:transparent!important'),'market cards flattened');
// sections in order
const secs=['Price','Momentum','Derivatives','Sentiment','Evidence'].map(x=>js.indexOf('sec("'+x+'")'));
check(secs.every(x=>x>0)&&secs.every((x,i)=>i===0||x>secs[i-1]),'sections ordered');
// expanded colour-coded, not grey
check(css.includes('.mt-def{color:var(--text)'),'def text not muted');
check(js.includes('colourDef(def, tone)'),'def colourised');
check(js.includes('mt-exp-'),'expanded tone border');
// functional: colourDef colours numbers + semantic words, escapes html
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const spanSrc=js.match(/var span = function \(tone, text\) \{[^}]+\};/)[0];
const cdSrc=js.match(/var colourDef = function \(def, tone\) \{[\s\S]*?\n    \};/)[0];
const colourDef=eval('(function(){var esc='+esc.toString()+';'+spanSrc+cdSrc+'return colourDef;})()');
const out=colourDef('Wilder RSI(14). Green \u226430, red \u226570. Crowded long, WAIT not BUY. <b>x</b>','mt-pr');
check(out.includes('<span class="mt-g">Green</span>'),'Green coloured');
check(out.includes('<span class="mt-r">red</span>'),'red coloured');
check(out.includes('<b class="mt-pr">30</b>'),'threshold 30 coloured');
check(out.includes('<b class="mt-pr">70</b>'),'threshold 70 coloured');
check(out.includes('<span class="mt-r">crowded long</span>'),'crowded long red');
check(out.includes('<span class="mt-a">WAIT</span>'),'WAIT amber');
check(out.includes('<span class="mt-g">BUY</span>'),'BUY green');
check(out.includes('&lt;b&gt;'),'html escaped');
// multi-part values coloured per part
check(js.includes('span(tonePct(fin(m.change7d))'),'7d own tone');
check(js.includes('span(tonePct(fin(m.change30d))'),'30d own tone');
check(js.includes('v === "UP" ? "mt-g"'),'MTF per-part tone');
check(js.includes('fz >= 2 ? "mt-r"'),'funding z own tone');
// updates entry
check(js.includes('Market one page, no boxes (v15)'),'updates entry');
console.log(`market_one_page: ${n-f}/${n} passed`);
if(f)process.exit(1);
