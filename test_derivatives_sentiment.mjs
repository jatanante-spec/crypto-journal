/* v12 Derivatives + sentiment pack A: real free sources or Unavailable. */
import fs from 'node:fs';
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const edge=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0;const check=(c,m)=>{n++;if(c)console.log('PASS',m);else{f++;console.log('FAIL',m);}};
// Edge sources
check(edge.includes('funding-rate-history?instId=" + encodeURIComponent(inst) + "&limit=90'),'funding history 90');
check(edge.includes('fundingZ')&&edge.includes('hist.length >= 20'),'funding z needs 20+ history');
check(edge.includes('long-short-account-ratio-contract?instId='),'crowd L/S endpoint');
check(edge.includes('long-short-account-ratio-contract-top-trader?instId='),'top trader L/S endpoint');
check(edge.includes('r[0] + 3600000 <= Date.now()'),'L/S last completed hour only');
check(edge.includes('api.alternative.me/fng/?limit=2'),'Fear & Greed alternative.me');
check(edge.includes('cpVsBtc_')&&edge.includes('currencies differ'),'vs BTC same-currency guard');
check(edge.includes('pairs.length < 31'),'vs BTC needs 31 aligned closes');
check(edge.includes('fearGreed: null, vsBtc: null'),'ctx carries new readings');
check(!edge.includes('liquidation'),'no invented liquidation clusters in edge');
// Frontend cells
const cells=app.slice(app.indexOf('function marketStatCellsHtml'),app.indexOf('function renderMarket(){'));
for(const label of ['Funding','Open interest','Long / short','Liquidation clusters','Fear & Greed','vs BTC'])
  check(cells.includes('cell("'+label+'"'),'cell '+label);
check(cells.includes('z \\u2265 +2 = crowded long'),'funding z explained');
check(cells.includes('new longs')&&cells.includes('new shorts'),'OI+price interpretation');
check(cells.includes('top 5% by position value'),'top trader defined');
check(cells.includes('no real free source publishes them'),'liq clusters honestly unavailable');
check(cells.includes('alternative.me'),'Fear & Greed attribution');
check(cells.includes('Beta ')&&cells.includes('correlation'),'beta/corr shown');
check(cells.includes('72 * 3600000'),'stale sentiment withheld');
check(!cells.includes('|| 0'),'no missing->0 in cells');
check(runtime.includes("window.CJ_VERSION = 'v24 · 27 Dec 2026'"),'version v12');
check(app.includes('Derivatives + sentiment (v12)'),'Updates entry');
console.log(`\n${n-f}/${n} PASS`);process.exit(f?1:0);
