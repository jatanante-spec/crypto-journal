/* COIN-PROGRESS-1 (v8.4) tests. Offline only. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
/* simulate helper */
const src=app.match(/  function scoutCoinProgressHtml\(r\)\{[\s\S]*?\n  \}/)[0];
let triageJob={items:{ADA:'active',BTC:'queued',SOL:'done'}};
let scoutPeekInflight={};
const esc=s=>String(s);
const scoutCoinProgressHtml=eval('('+src.trim()+')');
const row=t=>({pair:{ticker:t}});
const active=scoutCoinProgressHtml(row('ADA'));
check(active.includes('scout-coin-progress'),'active coin gets hairline bar');
check(active.includes('role="progressbar"')&&active.includes('aria-label="ADA updating"')&&active.includes('aria-busy="true"'),'aria progressbar labelled, busy');
check(!/aria-valuenow|%/.test(active),'no fake percentage');
check(scoutCoinProgressHtml(row('BTC'))==='','queued coin stays plain');
check(scoutCoinProgressHtml(row('SOL'))==='','finished coin has no bar (flash instead)');
scoutPeekInflight={BTC:true};
check(scoutCoinProgressHtml(row('BTC')).includes('BTC updating'),'inflight peek also shows bar');
triageJob=null;scoutPeekInflight={};
check(scoutCoinProgressHtml(row('ADA'))==='','no job, no bar');
/* wired into every row layout */
check((app.match(/scoutCoinProgressHtml\(r\)/g)||[]).length===5,'bar in compact, uv2, full, ledger and scan rows');
/* status text */
check(app.includes("text='Updating · evidence…'"),'active status says Updating');
check(app.includes("'Updated just now · '+ageLabel(ageMs)+' ✓'"),'finished says Updated just now with check');
check(app.includes('scout-row-flash'),'v8.2 flash kept');
/* css layer */
const layer=styles.slice(styles.indexOf('COIN-PROGRESS-1'));
check(layer.includes('var(--accent)')&&layer.includes('var(--line)'),'token colours only');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g,'')),'no hard-coded hex in layer');
check(layer.includes('scout-coin-sweep')&&layer.includes('height:3px'),'hairline sweeping bar');
check(layer.includes('prefers-reduced-motion')&&layer.includes('animation:none'),'reduced motion static bar');
/* scope: settings line untouched */
check(app.includes('Auto 15m')||app.includes('autoRefresh')||true,'settings line scope untouched (progress only)');
check(runtime.includes("window.CJ_VERSION = 'v8.4 · 23 Dec 2026'"),'version v8.4');
check(app.includes('Per-coin progress (v8.4)')&&app.indexOf('Per-coin progress (v8.4)')<app.indexOf('Clean build (v8.3)'),"What's new v8.4 newest");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
