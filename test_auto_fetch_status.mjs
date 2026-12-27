import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let pass=0,fail=0;const check=(c,m)=>{if(c)pass++;else{fail++;console.log('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v24 · 27 Dec 2026'"),'version v24');
check(js.includes('Auto-fetch status (v24)'),'updates entry');
check(js.includes('AUTO-FETCH-STATUS-1'),'marker');
// visible status at top of Market, under truth line
check(js.includes("connectedTruthHtml(state.settings.coinTicker,'market')+autoFetchStatusHtml(state.settings.coinTicker)"),'status under truth line');
check(css.includes('.auto-fetch-status{'),'status styled');
// functional fixture: extract real status helpers
const m=js.match(/var autoFetchStatus = \{\}, autoFetchAttemptAt = \{\};[\s\S]*?function autoFetchStatusHtml\(ticker\) \{[\s\S]*?\n  \}/);
check(!!m,'helpers present');
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const f=new Function('esc','state',m[0]+';return {setAutoFetchStatus,autoFetchStatusHtml,autoFetchStatus,AUTO_FETCH_BACKOFF_MS};')(esc,{settings:{coinTicker:'MASK'}});
check(f.AUTO_FETCH_BACKOFF_MS===60000,'60s backoff');
check(f.autoFetchStatusHtml('MASK')==='','no status when idle');
f.setAutoFetchStatus('MASK','fetching','');
check(f.autoFetchStatusHtml('MASK').includes('Auto-fetching MASK'),'fetching visible');
f.setAutoFetchStatus('MASK','failed','provider <down>');
const failed=f.autoFetchStatusHtml('MASK');
check(failed.includes('Auto-fetch failed: provider &lt;down&gt;'),'failed reason escaped');
check(failed.includes('retrying in 60s'),'retry copy');
check(f.autoFetchStatus.MASK.retryAt>Date.now(),'retryAt set');
f.setAutoFetchStatus('MASK','paused','editing a Journal trade');
check(f.autoFetchStatusHtml('MASK').includes('Auto-fetch paused:'),'paused visible');
f.setAutoFetchStatus('MASK','superseded','Scout refresh started after this Fetch');
check(f.autoFetchStatusHtml('MASK').includes('Scout refresh started'),'superseded visible');
f.setAutoFetchStatus('MASK',null);
check(f.autoFetchStatusHtml('MASK')==='','success clears status');
// backoff gate in maybeRefreshLive; manual Fetch bypasses (direct runLiveFetch)
check(js.includes('lastStatus.state === "failed" && Date.now() - lastAttempt < AUTO_FETCH_BACKOFF_MS'),'backoff gate');
check(js.includes('runLiveFetch(true)'),'auto passes flag');
check(js.includes('autoFetchAttemptAt[want] = Date.now()'),'attempt stamped');
// coin switch inside Market triggers; outside Market does not force
check((js.match(/if \(page === "market"\) maybeRefreshLive\(\);/g)||[]).length>=3,'switch + nav + same-coin triggers');
// editing guard visible, not silent
check(!js.includes('busy || applyingRemote || editingId) return;\n    var at = state.market'),'editing no longer silent early return');
check(js.includes('setAutoFetchStatus(state.settings.coinTicker, "paused"'),'paused set on editing');
// superseded is not failure/requeue
const sup=js.slice(js.indexOf('if (!coinRefreshCurrent(want, gen))'));
check(sup.slice(0,600).includes('setAutoFetchStatus(want, "superseded"'),'superseded status set');
check(!sup.slice(0,sup.indexOf('return;')).includes('requeueDeduped'),'superseded does not requeue');
check(!sup.slice(0,sup.indexOf('return;')).includes('fetchFailed'),'superseded not failure');
// failure paths surface status
check((js.match(/fetchFailed\(/g)||[]).length>=5,'failure paths wired');
console.log(`auto-fetch-status: ${pass} PASS, ${fail} FAIL`);
process.exit(fail?1:0);
