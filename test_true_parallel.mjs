import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let pass=0,fail=0;const check=(c,m)=>{if(c)pass++;else{fail++;console.log('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v23 · 27 Dec 2026'"),'version v23');
check(js.includes('True parallel refresh (v23)'),'updates entry');
check(!js.includes('Scout refresh operations are still running'),'manual Fetch block removed');
check(!js.includes('marketAutoFetchRetry=setTimeout'),'auto-fetch deferral removed');
check(js.includes('TRUE-PARALLEL-1'),'marker');
// generation guard functional fixture: extract the real functions
const m=js.match(/var coinRefreshGen = \{\}, coinRefreshSeq = 0;[\s\S]*?function coinRefreshCurrent\(ticker,gen\)\{[^}]*\}/);
check(!!m,'gen functions present');
const f=new Function(m[0]+';return {claimCoinRefresh,coinRefreshCurrent};')();
const peekGen=f.claimCoinRefresh('OCEAN');
const fetchGen=f.claimCoinRefresh('OCEAN');
check(fetchGen>peekGen,'later start claims higher gen');
check(!f.coinRefreshCurrent('OCEAN',peekGen),'older peek superseded');
check(f.coinRefreshCurrent('OCEAN',fetchGen),'fetch current');
const filGen=f.claimCoinRefresh('FIL');
check(f.coinRefreshCurrent('OCEAN',fetchGen)&&f.coinRefreshCurrent('FIL',filGen),'parallel different coins both current');
check(js.includes('applyPeekToBook(want, live, null, peekMeta.gen)'),'peek applies with gen');
check(js.includes('applyPeekToBook(want, payload, "CoinGecko", gen)'),'fetch applies with gen');
check(js.includes('typeof coinRefreshCurrent'),'apply guard');
check(js.includes("verified={ok:true,reason:'superseded by Market Fetch'}"),'superseded peek handled');
// dedupe
check(js.includes('scoutPeekQueue.splice(qAt, 1); dedupedQueued = true;'),'queued same coin deduped');
check(js.includes('triageJobOutcome(want, true)'),'fetch marks deduped done');
check(js.includes('function requeueDeduped()'),'requeue on failure');
check((js.match(/requeueDeduped\(\);/g)||[]).length>=3,'requeue wired failure/unusable/timeout');
// rerender
check(js.includes("want===state.settings.coinTicker&&page==='market'&&!editingId)render()"),'scout landing rerenders market');
// watchdog / scout start exempt from busy
check(js.includes('watchdog exempt from Market busy'),'watchdog exempt');
check(!/function smartQueueWatchdog\(\)\{\s*\n\s*if\([^)]*busy/.test(js),'watchdog no busy gate');
check(js.includes('Scout may start while Market Fetch runs'),'scout start parallel');
// timeout
check(js.includes('Fetch timed out'),'client fetch timeout');
check(runtime.includes('timeoutMs: 45000'),'runtime market timeout explicit');
console.log(`true-parallel: ${pass} PASS, ${fail} FAIL`);
process.exit(fail?1:0);
