import fs from 'node:fs';
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0; const check=(c,m)=>{n++; if(!c){f++; console.error('FAIL',m);}};
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v14');
// overlap: measure real header, not hidden nav/budget only
check(js.includes('MARKET-TOP-1'),'market top marker');
check(js.includes('document.querySelector("#main .budget-bar")'),'measures micro-line');
check(js.includes('document.querySelector("#main .cmd-strip")'),'measures tabs');
check(js.includes('document.querySelector("#main #al-strip")'),'measures alert strip');
check(js.includes('--cj-header-h'),'header var set');
check(js.includes('rail.style.top = headerH'),'rail below header');
check(css.includes('body.command-strip-mode #main .budget-bar{position:sticky'),'micro sticky');
check(css.includes('top:var(--cj-budget-h,18px)'),'tabs below micro');
check(css.includes('top:var(--cj-header-h,52px)'),'pills below header');
check(js.includes('rail.getBoundingClientRect().height'),'scroll offset includes rail height');
// auto-fetch
check(js.includes('MARKET-AUTOFETCH-1'),'autofetch marker');
check(js.includes('climateCtxTriedAt = {}'),'per-coin throttle');
check(js.includes('climateCtxTriedAt[state.settings.coinTicker]'),'throttle keyed by coin');
check(js.includes('ctxMissing = !cc'),'missing ctx detected');
check(js.includes('!cc.positioning || !cc.fearGreed || !cc.vsBtc'),'missing v12 fields detected');
check(js.includes('quoteStale'),'stale quote forces fetch');
check(js.includes('TRUE-PARALLEL-1: Market auto-fetch no longer defers'),'v23 auto-fetch parallel');
check(!js.includes('marketAutoFetchRetry=setTimeout'),'v23 no queue deferral retry');
check(!js.includes('Date.now() - climateCtxTriedAt >='),'no global throttle left');
console.log(`market_top_autofetch: ${n-f}/${n} passed`);
if(f)process.exit(1);
