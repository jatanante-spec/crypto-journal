/* v10 Market A+B: true stats + colours/taps. */
import fs from 'node:fs';
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const edge=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
let n=0,f=0;const check=(c,m)=>{n++;if(c)console.log('PASS',m);else{f++;console.log('FAIL',m);}};
// Edge true stats
check(edge.includes('rangeBasis: "rolling24h"'),'rolling basis labelled');
check(!edge.includes('price_change_percentage_24h || 0'),'no missing->0 coin endpoint');
check(!edge.includes('price_change_percentage_24h_in_currency || row.price_change_percentage_24h'),'GBP-only markets change');
check(edge.includes('md.price_change_percentage_24h_in_currency && md.price_change_percentage_24h_in_currency[currency]'),'GBP coin-endpoint change');
check(edge.includes('yahooChartPack_(ticker, currency, "1h", "1mo")'),'Yahoo rolling hourly');
check(!edge.includes('regularMarketDayHigh != null ? meta.regularMarketDayHigh'),'no calendar-day high');
check(edge.includes('oiScope: "all "'),'OI all-contracts scope');
check(edge.includes('if (value == null'),'n_ null-safe');
// Frontend missing/composite
check(app.includes('missing change = unavailable, never 0%'),'missing never 0');
check(!app.includes('m.composite < 45'),'composite out of STAND ASIDE');
check(!app.includes('m.composite >= 70'),'composite out of tape action');
check(app.includes('heuristic score'),'composite renamed heuristic');
check(app.includes('16d close range'),'16d close range renamed');
check(app.includes("'~9d hourly'")&&!app.includes("'~7d hourly'"),'chart 9d label');
// Layout
const rm=app.slice(app.indexOf('function renderMarket(){'),app.indexOf('function renderTrend() {'));
check(rm.includes('cdDecision(f)+climateTab+marketStatCellsHtml(f)'),'verdict+Climate+stats first');
check(!rm.includes('weeklyStructureHtml()')&&!rm.includes('marketPredictionDashboardHtml')&&!rm.includes('derivativesPanelHtml()'),'dead panels off tab');
check(app.includes('mt-cell')&&app.includes('24h (rolling)'),'tappable stat cells');
check(app.includes('manual override')&&app.includes('Reset to fetched values'),'manual override banner/reset');
// Colours
check(css.includes('.mt-g{color:var(--green)'),'colour rule green');
check(css.includes('.climate-tone-neutral{--climate-neutral:var(--muted)}'),'no blue neutral');
check(css.includes('.cd-volume-active'),'volume coloured by state');
check(runtime.includes("window.CJ_VERSION = 'v12 · 27 Dec 2026'"),'version v10');
check(app.includes('Market true stats + colours (v10)'),'Updates entry');
console.log(`\n${n-f}/${n} PASS`);process.exit(f?1:0);
