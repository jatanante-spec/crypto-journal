/* VISIBLE-REFRESH-1 (v8.2) tests. Offline only. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const styles=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
/* ageLabel seconds */
const ageSrc=app.match(/function ageLabel\(ms\) \{[\s\S]*?\n  \}/)[0];
const ageLabel=eval('('+ageSrc.replace('function ageLabel','function')+')');
check(ageLabel(2000)==='just now','ageLabel just now under 5s');
check(ageLabel(12000)==='12s ago','ageLabel seconds in first minute');
check(ageLabel(180000)==='3m ago','ageLabel minutes unchanged');
check(app.includes("'Updated just now · '+ageLabel(ageMs)"),'row says Updated just now with seconds');
/* active coin in bar */
const sumSrc=app.match(/  function scoutStatusSummary\([\s\S]*?\n  \}/)[0];
const scoutStatusSummary=eval('('+sumSrc.trim()+')');
const base={running:true,total:43,settled:12,done:12,failed:0,cancelled:0,interrupted:0,paused:false,stopped:false,batchState:'done',batchCount:42,bgAgeMs:null,bgAgeText:'',bgStatus:'unavailable',bgCount:0,libraryCount:43,staleMs:900000,activeTicker:'BTC'};
check(scoutStatusSummary(base).text==='Evidence: BTC · 12/43','bar names active coin with count');
check(scoutStatusSummary({...base,activeTicker:'',nextTicker:'ADA'}).text==='Next: ADA · 12/43','gap names next coin (v8.5)');
check(scoutStatusSummary({...base,activeTicker:''}).text==='Prices 42/43 · evidence refreshing','no active or next coin keeps prices line');
check(scoutStatusSummary({...base,paused:true}).text.startsWith('Waiting for provider'),'provider pause still wins');
check(app.includes('activeTicker:scoutActiveTicker()'),'status inputs carry active ticker');
/* flash */
check(app.includes('function scoutMarkFlash(ticker)'),'flash helper exists');
check(app.includes("triageJob.lastDoneTicker=ticker;")&&app.includes("triageJob.doneOrder.push(ticker);scoutMarkFlash(ticker);"),'evidence completion flashes row and records last done + finish order');
check(app.includes('out.changedTickers.push(t);'),'snapshot-changed rows flash');
check(app.includes("classList.add('scout-row-flash')"),'flash class applied after render');
const layer=styles.slice(styles.indexOf('VISIBLE-REFRESH-1'));
check(layer.includes('var(--green-bg)')&&layer.includes('var(--green)'),'flash token colours');
check(!/#[0-9a-fA-F]{3,8}\b/.test(layer.replace(/\/\*[\s\S]*?\*\//g,'')),'no hard-coded hex in flash layer');
check(layer.includes('prefers-reduced-motion'),'flash respects reduced motion');
/* freeze + displayed queue order */
check(app.includes('triageFrozenOrder=displayedOrder.slice();'),'order captured at job start');
check(app.includes('if(triageFrozenOrder&&scoutJobRunning())'),'sort frozen while job runs');
check(app.includes('if(!scoutJobRunning())triageFrozenOrder=null;'),'order unfrozen after job');
check(app.includes('var displayedAt={}')&&app.includes('return da-db;'),'queue follows displayed order after priority');
check(app.includes('smartCoinPriority(a):3'),'priority groups still first');
/* 24h kept, labelled */
check(app.includes("change=r.change!=null?"),'24h change not blanked while pending');
check(app.includes("'price fresh · '"),'pending change labelled price fresh');
check(app.includes("row.context=Object.assign({},row.context,{ready:false"),'cue still withheld while pending (price is not evidence)');
/* polling + queue-finish load */
check(app.includes("setInterval(function(){if(page==='scout'&&!document.hidden&&!editingId&&!busy&&!scoutPeekCount()&&!scoutPeekQueue.length)maybeLoadMarketSnapshots(true);},60000);"),'polls snapshots 60s while Scout visible, not queueing/editing');
check((app.match(/maybeLoadMarketSnapshots\(true\)/g)||[]).length>=2&&app.includes('function peekDone()'),'snapshot load on queue finish wired (shared peekDone)');
/* batch newer-check simulation */
const applySrc=app.match(/function applyBatchQuotes\(result\)\{[\s\S]*?\n  \}/)[0];
check(applySrc.includes('if(!(atMs>existingMs))return;'),'batch newer-check present');
check(!applySrc.includes('lastFetchedAt=')&&!applySrc.includes('scoutPeekStatus='),'batch still never stamps evidence');
const state={settings:{coinLibrary:['BTC','ADA'],removedCoins:{}},books:{BTC:{market:{price:100,lastFetchedAt:'2026-12-22T23:50:00.000Z',quoteAt:'2026-12-22T23:50:00.000Z'}},ADA:{market:{price:1,lastFetchedAt:'2026-12-22T20:00:00.000Z'}}}};
const ensureCoinBook=(t)=>{state.books[t]=state.books[t]||{market:{}};};const coinRemoved=()=>false;const pairByTicker=(t)=>({ticker:t,id:t.toLowerCase()});
const applyBatchQuotes=eval('('+applySrc.replace('function applyBatchQuotes','function')+')');
const applied=applyBatchQuotes({at:'2026-12-22T23:45:00.000Z',quotes:[{ticker:'BTC',price:90,change24h:-1},{ticker:'ADA',price:2,change24h:3}]});
check(applied===1&&state.books.BTC.market.price===100,'late batch does not jump fresher coin backwards');
check(state.books.ADA.market.price===2&&state.books.ADA.market.quoteAt==='2026-12-22T23:45:00.000Z','batch still applies to stale coin');
check(runtime.includes("window.CJ_VERSION = 'v9.10 · 26 Dec 2026'"),'version v8.5');
check(app.includes('Visible refresh (v8.2)')&&app.indexOf('Visible refresh (v8.2)')<app.indexOf('Slim header (v8.1)'),"What's new v8.2 newest");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
