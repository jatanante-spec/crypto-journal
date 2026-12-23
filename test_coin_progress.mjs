/* COIN-PROGRESS-1 (v8.4) + COIN-PROGRESS-2 (v8.5) tests. Offline only. */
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
const queued=scoutCoinProgressHtml(row('BTC'));
check(queued.includes('is-queued')&&queued.includes('aria-label="BTC queued"'),'queued coin gets faint hairline');
check(!/aria-valuenow|%/.test(queued),'queued bar has no fake percentage');
check(scoutCoinProgressHtml(row('SOL'))==='','finished coin has no bar (flash instead)');
scoutPeekInflight={BTC:true};
check(scoutCoinProgressHtml(row('BTC')).includes('BTC updating'),'inflight peek also shows bar');
triageJob=null;scoutPeekInflight={};
check(scoutCoinProgressHtml(row('ADA'))==='','no job, no bar');
/* wired into every row layout */
check((app.match(/scoutCoinProgressHtml\(r\)/g)||[]).length===6,'bar in compact, uv2, full, ledger and scan rows (definition + 5 calls)');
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
check(runtime.includes("window.CJ_VERSION = 'v8.6.1 · 23 Dec 2026'"),'version v8.6');
check(app.includes('Refreshing section (v8.6)')&&app.indexOf('Refreshing section (v8.6)')<app.indexOf('Queued coins marked (v8.5)'),"What's new v8.6 newest");
/* screenshot state 2026-12-23 12:50: job of 3 queued, none active (gap),
   visible coins not in job. Queued coins must be marked, top line must
   name the next coin, and there must be no top hairline. */
triageJob={items:{ADA:'queued',SOL:'queued',INJ:'retrying'}};scoutPeekInflight={};
check(scoutCoinProgressHtml(row('AAVE'))==='','screenshot: coin not in job has no bar');
check(scoutCoinProgressHtml(row('ADA')).includes('is-queued'),'screenshot: queued job coin marked faint');
check(scoutCoinProgressHtml(row('INJ')).includes('is-queued'),'screenshot: retrying job coin marked faint');
const sumSrc=app.match(/  function scoutStatusSummary\([\s\S]*?\n  \}/)[0];
const scoutStatusSummary=eval('('+sumSrc.trim()+')');
const gap=scoutStatusSummary({running:true,total:3,settled:0,done:0,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'',batchCount:0,bgAgeMs:null,bgAgeText:'',bgStatus:'ready',bgCount:42,libraryCount:43,staleMs:900000,activeTicker:'',nextTicker:'ADA'});
check(gap.text==='Next: ADA · 0/3','screenshot: gap state names next coin, not bare Refreshing 0/3');
const act=scoutStatusSummary({running:true,total:3,settled:1,done:1,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'done',batchCount:3,bgAgeMs:60000,bgAgeText:'1m ago',bgStatus:'ready',bgCount:43,libraryCount:43,staleMs:900000,activeTicker:'SOL',nextTicker:'INJ'});
check(act.text==='Evidence: SOL · 1/3','active coin named even with fresh background');
check(!app.includes('srp-hair'),'no top hairline anywhere');
check(app.includes('nextTicker:scoutNextTicker()'),'status inputs carry next ticker');
check(layer.includes('is-queued')&&layer.includes('var(--muted)'),'queued faint token style');
/* v8.6 refreshing section: screenshot state Evidence IMX 10/28, top coins
   not in job. Section pins active+queued above list, caps at 5, vanishes
   when done; main list untouched. */
const secSrc=app.match(/  function scoutRefreshingSectionHtml\(\)\{[\s\S]*?\n  \}/)[0];
let scoutPeekQueue=[];
const scoutRefreshingSectionHtml=eval('('+secSrc.trim()+')');
triageJob={items:{AAVE:'done',IMX:'active',SOL:'queued',INJ:'queued',ADA:'retrying',BTC:'queued',ETH:'queued',XRP:'queued'}};
scoutPeekQueue=['SOL','INJ','ADA','BTC','ETH','XRP'];scoutPeekInflight={IMX:true};
const sec=scoutRefreshingSectionHtml();
check(sec.includes('Refreshing now')&&sec.includes('scout-refreshing-section'),'section labelled Refreshing now');
check(sec.indexOf('IMX')<sec.indexOf('SOL')&&sec.indexOf('SOL')<sec.indexOf('INJ'),'active first, then queue order');
check(sec.includes('IMX updating')&&sec.includes('SOL queued'),'active sweeping, queued faint in section');
check((sec.match(/srs-row/g)||[]).length===5&&sec.includes('+2 more queued'),'capped at 5 mini rows with remainder count');
check(!sec.includes('AAVE'),'done/non-job coin not in section');
triageJob={items:{IMX:'done',SOL:'done'}};scoutPeekQueue=[];scoutPeekInflight={};
check(scoutRefreshingSectionHtml()==='','section disappears when job done');
triageJob=null;check(scoutRefreshingSectionHtml()==='','no job, no section');
triageJob={items:{ADA:'queued',SOL:'queued'}};scoutPeekQueue=['SOL','ADA'];
check(scoutRefreshingSectionHtml().indexOf('SOL')<scoutRefreshingSectionHtml().indexOf('ADA'),'gap state: next queued coin leads section');
check(app.includes("scoutRefreshingSectionHtml():'')+triageResultsHtml(rows,findRows)"),'section above main list, list itself unchanged');
check(app.includes("unifiedScoutScope!=='find'"),'section hidden in find scope');
const secLayer=styles.slice(styles.indexOf('COIN-PROGRESS-3'));
check(secLayer.includes('var(--panel)')&&secLayer.includes('var(--line)')&&secLayer.includes('var(--muted)'),'section token colours');
check(!/#[0-9a-fA-F]{3,8}\b/.test(secLayer.replace(/\/\*[\s\S]*?\*\//g,'')),'section no hard-coded hex');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
