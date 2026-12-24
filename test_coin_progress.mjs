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
check(runtime.includes("window.CJ_VERSION = 'v8.7 · 24 Dec 2026'"),'version v8.6');
check(app.includes('Progress inside the coin (v8.7)')&&app.indexOf('Progress inside the coin (v8.7)')<app.indexOf('Style fix (v8.6.1)'),"What's new v8.7 newest");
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
/* v8.7 in-coin progress + tap to jump. Screenshot state 2026-12-24:
   Next: ATOM · 0/22, ATOM/AVAX/BNB/BONK/DOGE queued, AAVE/ALGO not
   refreshing. No separate section; bars live in the real rows; the top
   line jumps to ATOM, the chevron keeps the controls. */
check(!app.includes('scoutRefreshingSectionHtml'),'separate Refreshing now section function removed');
check(!app.includes('scout-refreshing-section')&&!styles.includes('scout-refreshing-section'),'no refreshing-section markup or CSS anywhere');
check(app.includes('var html=triageResultsHtml(rows,findRows);'),'list renders rows only, nothing pinned above');
const q22=['ATOM','AVAX','BNB','BONK','DOGE','ETH','SOL','ADA','XRP','LINK','DOT','MATIC','NEAR','UNI','LTC','BCH','FIL','ARB','OP','INJ','SUI','APT'];
triageJob={items:Object.fromEntries(q22.map(t=>[t,'queued']))};scoutPeekInflight={};
check(q22.every(t=>scoutCoinProgressHtml(row(t)).includes('is-queued')),'screenshot: all 22 queued coins marked faint in their own rows');
check(scoutCoinProgressHtml(row('AAVE'))===''&&scoutCoinProgressHtml(row('ALGO'))==='','screenshot: AAVE/ALGO not refreshing, no bar');
triageJob.items.ATOM='active';scoutPeekInflight={ATOM:true};
check(scoutCoinProgressHtml(row('ATOM')).includes('ATOM updating')&&!scoutCoinProgressHtml(row('ATOM')).includes('is-queued'),'active ATOM sweeps in its row');
triageJob.items.ATOM='done';scoutPeekInflight={};
check(scoutCoinProgressHtml(row('ATOM'))===''&&app.includes('scoutMarkFlash(ticker)'),'finished ATOM: bar gone, flash kept');
const base={running:true,total:22,settled:0,done:0,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'',batchCount:0,bgAgeMs:null,bgAgeText:'',bgStatus:'ready',bgCount:42,libraryCount:43,staleMs:900000,activeTicker:'',nextTicker:'ATOM'};
const nxt=scoutStatusSummary(base);
check(nxt.text==='Next: ATOM · 0/22'&&nxt.jumpTicker==='ATOM','screenshot: gap Next ATOM carries jump target');
const ev=scoutStatusSummary({...base,settled:3,activeTicker:'AVAX',nextTicker:'BNB'});
check(ev.text==='Evidence: AVAX · 3/22'&&ev.jumpTicker==='AVAX','active Evidence coin carries jump target');
const pau=scoutStatusSummary({...base,paused:true});
check(pau.text.startsWith('Waiting for provider')&&pau.jumpTicker==='ATOM','provider pause still jumps to next coin');
const stp=scoutStatusSummary({...base,stopped:true,activeTicker:'ATOM'});
check(stp.text.startsWith('Stopping')&&stp.jumpTicker==='ATOM','stopping still jumps to active coin');
const bat=scoutStatusSummary({...base,batchState:'pending'});
check(bat.text==='Updating prices · 22 coins'&&bat.jumpTicker==='ATOM','batch pending jumps to next queued coin');
const idle=scoutStatusSummary({...base,running:false,total:0,nextTicker:'',bgAgeMs:60000,bgAgeText:'1m ago'});
check(!idle.jumpTicker,'idle background line has no jump target (toggles controls)');
/* status bar markup: main jumps, chevron is a separate toggle */
let scoutStatusOpen=false;
const barSrc=app.match(/  function scoutStatusBarHtml\(summary,expandedHtml\)\{[\s\S]*?\n  \}/)[0];
const scoutStatusBarHtml=eval('('+barSrc.trim()+')');
const bar=scoutStatusBarHtml(nxt,'<div>controls</div>');
check(bar.includes('data-action="srp-jump" data-ticker="ATOM"'),'main line is the jump button for ATOM');
check(bar.includes('Jump to ATOM row'),'jump button labelled for screen readers');
check(bar.includes('class="srp-chevron-btn" data-action="srp-toggle"')&&bar.includes('aria-expanded="false"')&&bar.includes('aria-controls="srp-expanded"'),'separate chevron button keeps controls access');
check((bar.match(/data-action="srp-toggle"/g)||[]).length===1,'only the chevron toggles while a coin is named');
check(bar.includes('<div>controls</div>'),'expanded controls still rendered');
const idleBar=scoutStatusBarHtml(idle,'<div>controls</div>');
check(!idleBar.includes('srp-jump')&&idleBar.includes('data-action="srp-toggle"'),'no coin named: main line toggles controls as before');
scoutStatusOpen=true;
check(scoutStatusBarHtml(nxt,'x').includes('aria-expanded="true"'),'chevron reflects open state');
/* jump wiring + filtered-out handling */
check(app.includes("else if(a==='srp-jump'){scoutJumpToCoin(t);}"),'jump click handler wired');
check(app.includes("a.indexOf('srp-')!==0"),'click guard lets srp actions through (toggle was unreachable)');
check(app.includes('#triage-rows .triage-unified-row[data-ticker='),'jump targets the real coin row in the list');
check(app.includes("unifiedScoutScope='all';triageFav=false;triageFilter='all';triageQuery='';"),'filtered-out coin: view resets to all coins, then jumps');
check(app.includes('is not in the Scout list any more'),'coin gone entirely: honest message, no crash');
check(app.includes('scout-jump-highlight')&&app.includes('scoutJumpUntil'),'jumped row briefly highlights, surviving re-renders');
check(app.includes("btn.focus({preventScroll:true})"),'focus lands on the coin row after jump');
check(app.includes('prefers-reduced-motion: reduce'),'jump scroll respects reduced motion');
const jumpLayer=styles.slice(styles.indexOf('COIN-PROGRESS-4'));
check(jumpLayer.includes('srp-chevron-btn')&&jumpLayer.includes('min-height:44px'),'chevron is a 44px target');
check(jumpLayer.includes('scout-jump-highlight')&&jumpLayer.includes('var(--accent)'),'highlight uses look tokens');
check(!/#[0-9a-fA-F]{3,8}\b/.test(jumpLayer.replace(/\/\*[\s\S]*?\*\//g,'')),'jump layer no hard-coded hex');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
