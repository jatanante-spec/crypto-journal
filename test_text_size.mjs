/* TEXT-SIZE-1 (v9.5) tests. Offline only.
   John's A · Subtle: readable text ~12% bigger app-wide, text only.
   The layer must set font-size (and the --sm-* type tokens) and nothing
   that changes a box: no padding/margin/border/width/height/gap. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));

const start=styles.indexOf('/* TEXT-SIZE-1 (v9.5)');
check(start>0,'TEXT-SIZE-1 layer present');
const layer=styles.slice(start,styles.indexOf('/* ULTRA-TOP-1'));
check(styles.trimEnd().endsWith('</style>'),'layer inside the style tag, nothing after it');
check(start>styles.indexOf('COIN-PROGRESS-4'),'layer after coin-progress (ULTRA-TOP-1 v9.11 squeezes header only after it)');

/* text only: strip comments, then every declaration must be font-size
   or a --sm-* type token */
const body=layer.replace(/\/\*[\s\S]*?\*\//g,'').replace('</style>','').replace(/@media\([^)]*\)/g,'@media');
const decls=[...body.matchAll(/([a-z-]+)\s*:/g)].map(m=>m[1]);
const bad=[...new Set(decls.filter(d=>d!=='font-size'&&!d.startsWith('--sm-')))];
check(bad.length===0,'layer sets font-size only, no box properties (bad: '+bad.join(',')+')');
check(!/padding|margin|border|width|height|gap|border-radius/.test(body),
  'no padding/margin/border/width/height/gap/radius in layer');

/* ~12% scale, app-wide */
check(layer.includes('--sm-text:16.8px'),'base text 15 -> 16.8 (+12%)');
check(layer.includes('--sm-secondary:14.6px'),'secondary 13 -> 14.6 (+12%)');
check(/body\.command-strip-mode #main\{font-size:16\.8px!important\}/.test(layer),'#main base bigger');
check(layer.includes('.cmd-strip .cmd-btn{font-size:14.6px!important}'),'nav tabs 13 -> 14.6');
check(layer.includes('.budget-bar,')&&layer.includes('font-size:13.4px!important'),'money line 12 -> 13.4');
check(layer.includes('.page-head h2')&&layer.includes('font-size:26.9px!important'),'page titles 24 -> 26.9');
check(layer.includes('#main .btn{font-size:15.7px!important}'),'buttons 14 -> 15.7');
check(layer.includes('#main .field label{font-size:14.6px!important}'),'field labels 13 -> 14.6');
check(layer.includes('#main table{font-size:14.6px!important}'),'tables 13 -> 14.6');
check(layer.includes('.market-hybrid-title'),'Market titles covered (app-wide, not Scout only)');
check(layer.includes('.insight-lesson'),'Journal insight covered');
check(layer.includes('.manual-sec p'),'Manual/Updates covered');
check(/@media\(max-width:760px\)\{[\s\S]*?textarea\{font-size:16px!important\}/.test(layer),
  'mobile inputs stay 16px (readable, no-zoom)');

/* Scout demo screen: exact screenshot sizes +12% */
check(layer.includes('.uc-coin{font-size:15.7px!important}'),'Scout coin 14 -> 15.7');
check(layer.includes('.uc-price{font-size:13.4px!important}'),'Scout price 12 -> 13.4');
check(layer.includes('.uc-chg{font-size:11.2px!important}'),'Scout change 10 -> 11.2');
check(layer.includes('button.su-verdict{font-size:10.1px!important}'),'Scout verdict 9 -> 10.1');
check(layer.includes('button.su-reason-button{font-size:11.2px!important}'),'Scout reason 10 -> 11.2');
check(layer.includes('.su-badges>*{font-size:10.1px!important}'),'Scout badges 9 -> 10.1');
check(layer.includes('button.sbr-chip{font-size:10.1px!important}'),'Scout chips 9 -> 10.1');
check(layer.includes('.su-status{font-size:10.1px!important}'),'Scout status 9 -> 10.1');
check(layer.includes('button.srp-line{font-size:14.6px!important}'),'Evidence line 13 -> 14.6');
check(layer.includes('.scout-watch-sum{font-size:12.9px!important}'),'settings line 11.5 -> 12.9');
check(layer.includes('.pf-health-bar{font-size:11.2px!important}'),'health bar 10 -> 11.2');
check(layer.includes('.triage-whisper-c-title{font-size:15.7px!important}'),'Scout title 14 -> 15.7');

/* boxes untouched underneath: coin row padding/border/bar rules unchanged */
check(styles.includes('#main .triage-compact-page #triage-rows .scout-unified-minimal{padding:10px 2px 9px!important}'),
  'coin row padding unchanged');
check(styles.includes('body.command-strip-mode #main .scout-coin-progress{height:3px!important'),
  'progress bar thickness unchanged');

/* sign-in (runtime) same scale */
check(runtime.includes('font:16.8px/1.45'),'sign-in base 15 -> 16.8');
check(runtime.includes('font-size:24.6px'),'sign-in title 22 -> 24.6');
check(runtime.includes('.cj-small{font-size:14px'),'sign-in small 12.5 -> 14');

/* version + What's new */
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"),'version v9.5');
check(app.includes('Bigger text, same boxes (v9.5)')&&
  app.indexOf('Queue watchdog (v9.6)')<app.indexOf('Bigger text, same boxes (v9.5)'),
  "What's new v9.6 newest, v9.5 kept");
check(pkg.scripts.test.includes('test_text_size.mjs'),'npm test runs text-size suite');

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
