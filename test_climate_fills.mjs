import fs from 'node:fs';
let pass=0,fail=0; const check=(c,m)=>{ if(c)pass++; else {fail++; console.log('FAIL',m);} };
const edge=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v19');
check(js.includes('Climate fills itself (v19)'),'updates entry');
// identity decoupled
const ctxSrc=edge.slice(edge.indexOf('async function cpClimateCtx_'),edge.indexOf('function jsonResponse'));
check(!ctxSrc.includes('bpKrakenAsset_'),'climate ctx no allowlist gate');
check(!edge.includes('Coin identity is not on the verified list'),'old skip message gone');
const packSrc=edge.slice(edge.indexOf('async function fetchHourlyPack'),edge.indexOf('function bpKrakenAsset_'));
check(!packSrc.includes('bpKrakenAsset_(id,symbol); // Shared'),'hourly pack no pre-gate');
check(edge.includes('const asset=bpKrakenAsset_(coinId,ticker)'),'kraken path keeps verified map');
// cron backfill
check(edge.includes('cpClimateCtx_(c.id, c.vs, c.ticker)'),'cron fetches climate');
check(edge.includes('climateCtx: settled[2]'),'cron stores climateCtx in evidence');
check(edge.includes('climate_at:evidence->climateCtx->>retrievedAt'),'cron reads climate age');
check(edge.includes('climateAt: snap.climate_at'),'candidate carries climateAt');
// cronSelect climate due behaviour
const fn=edge.slice(edge.indexOf('function cronSelectEvidence'));
const selectSrc=fn.slice(0,fn.indexOf('\n}\n')+3);
const cronSelectEvidence=eval('(() => { const CRON_EVIDENCE_DUE_MS=50*60*1000, CRON_EVIDENCE_PER_RUN=4; '+selectSrc+'; return cronSelectEvidence; })()');
const now=Date.now(), iso=ms=>new Date(ms).toISOString();
const slice=cronSelectEvidence([
 {ticker:'FRESH',priority:3,evidenceAt:iso(now-60000),climateAt:iso(now-60000)},
 {ticker:'OCEAN',priority:3,evidenceAt:iso(now-60000),climateAt:null},
 {ticker:'OLD',priority:3,evidenceAt:iso(now-3600000),climateAt:iso(now-3600000)},
],now,2);
check(slice[0].ticker==='OCEAN','missing climate due first: '+slice.map(x=>x.ticker));
check(slice[1].ticker==='OLD','old evidence next');
// client reason + merge + autofetch
check(js.includes('function climateUnknownReason'),'reason helper');
check(js.includes("climateUnknownReason(['Volatility:']"),'volatility reason');
check(js.includes("climateUnknownReason(['Backdrop']"),'backdrop reason');
check(js.includes("climateUnknownReason(['Positioning:']"),'positioning reason');
check(js.includes('t.volEvidenceSay'),'participation reason');
check(js.includes('ev.climateCtx.retrievedAt'),'snapshot climate merge');
check(js.includes('!cc.volatility || !cc.backdrop'),'autofetch missing vol/backdrop');
console.log(`climate-fills: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
