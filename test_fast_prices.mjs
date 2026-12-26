/* FAST-PRICES-1 (v6) regression tests. Offline only: no network, no Supabase.
   Batch quote pass, evidence honesty, honest counts, ETA, timeouts, fallback.
   Run: node test_fast_prices.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const fn = fs.readFileSync('supabase/functions/market-data/index.ts', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

/* --- Edge Function: batch quotes --- */
check(fn.includes('async function batchQuotesV1(coins, vs)'), 'batchQuotesV1 exists in Edge Function');
check(fn.includes('operation === "batchQuotesV1"'), 'batchQuotesV1 dispatched (versioned operation)');
check(fn.includes('i += 50'), 'batch chunks at 50 ids per CoinGecko call (43 coins = 1 call)');
check(fn.includes('chunk.map((c) => encodeURIComponent(c.id)).join(",")'), 'batch builds ids= list');
check(fn.includes('slice(0, 200)'), 'batch input capped at 200 coins');
check(fn.includes('/^[a-z0-9-]{2,60}$/') && fn.includes('missing.push(c.ticker)'), 'batch validates ids and reports missing coins');
check(fn.includes('source: "CoinGecko batch"'), 'batch quotes labelled by source');

/* --- Edge Function: parallel peek, timeouts, caching --- */
check(fn.includes('Promise.allSettled([') && fn.includes('fetchHourlyPack(coinId, vs, ticker, true)'),
  'peekLive runs market/closes/hourly in parallel, overlay skipped');
check(fn.includes('if (settled[0].status === "rejected") throw settled[0].reason;'),
  'market failure still fails the peek (fallbacks preserved)');
check((fn.match(/AbortSignal\.timeout\(8000\)/g) || []).length >= 3, 'fetchJson_ attempts bounded by 8s timeout');
check(fn.includes('"&days=120"') && !fn.includes('"&days=90"'), 'v9: daily closes days=120 (daily granularity), not hourly days=90');
check(fn.includes('"dailyPack2:"') && fn.includes('12 * 3600'), 'daily pack cached 12h');
check(fn.includes('Coinbase overlay skipped on Scout peek'), 'Coinbase overlay skipped on Scout peeks, labelled');

/* --- client: batch pass + fallback --- */
check(app.includes('.batchQuotesV1(coins,state.settings.vsCurrency'), 'client calls batchQuotesV1');
check(app.includes("triageJob.batchState='failed'; /* old function / provider down: old path */"),
  'batch failure falls back to old queue (old function safe)');
check(app.includes('var guard=setTimeout(go,12000)'), 'evidence queue never waits >12s on batch');
check(app.includes('fastBatchThenDrain(list)'), 'triageStart prices first, then drains evidence');
check(runtime.includes("method === 'batchQuotesV1'"), 'runtime routes batchQuotesV1 to market function');
check(runtime.includes('AbortSignal.timeout(timeoutMs)'), 'client requests bounded by timeout');

/* --- honesty: batch price is not evidence --- */
const applySrc = app.match(/function applyBatchQuotes\(result\)\{[\s\S]*?\n  \}/)[0];
check(!applySrc.includes('lastFetchedAt=') && !applySrc.includes('lastFetchedAt ='), 'applyBatchQuotes never writes lastFetchedAt (reads it only for the v8.2 newer-check)');
check(!applySrc.includes('scoutPeekStatus'), 'applyBatchQuotes never touches scoutPeekStatus');
check(applySrc.includes('m.quoteAt=at'), 'batch price stamped as quoteAt only');
check(app.includes("'○ Price fresh · evidence queued'"), 'row label: price fresh, evidence queued');
check(app.includes("'Prices updated · '+triageJob.batchCount+' of '+total+' · evidence refreshing'"),
  'progress title separates prices updated from evidence refreshing');
check(app.includes('scanState&&scanState!==\'done\'') && app.includes('row.context=Object.assign({},row.context,{ready:false'),
  'pending evidence still withholds cue/context (verdict cannot go ready on batch price)');

/* simulate applyBatchQuotes against a stale book */
const state = { settings: { coinLibrary: ['BTC'], removedCoins: {} },
  books: { BTC: { market: { price: 1, lastFetchedAt: '2026-12-20T00:00:00.000Z', scoutPeekStatus: 'success' } } } };
const ensureCoinBook = (t) => { state.books[t] = state.books[t] || { market: {} }; };
const coinRemoved = () => false; /* DATA-SAFETY-1 guard stubs */
const pairByTicker = (t) => ({ ticker: t, id: 'bitcoin' });
const applyBatchQuotes = eval('(' + applySrc.replace('function applyBatchQuotes', 'function') + ')');
const applied = applyBatchQuotes({ at: '2026-12-22T11:05:00.000Z', quotes: [
  { ticker: 'BTC', price: 35646, high24h: 36000, low24h: 35000, change24h: 1.0, source: 'CoinGecko batch' },
  { ticker: 'NOPE', price: 0 },
]});
check(applied === 1 && state.books.BTC.market.price === 35646, 'batch price applied to book');
check(state.books.BTC.market.lastFetchedAt === '2026-12-20T00:00:00.000Z',
  'evidence timestamp unchanged by batch price (still stale for verdicts)');
check(state.books.BTC.market.quoteAt === '2026-12-22T11:05:00.000Z', 'quoteAt stamped');

/* --- honest counts + ETA + gap reset --- */
check(app.includes("c.done+' evidence verified · '+c.active+' active · '+(c.queued+c.retrying)+' queued'"),
  'progress detail counts come from the job only (add up)');
check(!app.includes("c.done+' verified · '+scoutPeekCount()+' active · '+scoutPeekQueue.length+' queued'"),
  'raw-queue detail line removed');
check(app.includes('scoutPeekQueue=[]; /* FAST-PRICES-1'), 'restored raw queue dropped, rebuilt from job');
check(app.includes('if(scoutPeekQueue.indexOf(t)<0)scoutPeekQueue.push(t)'), 'queue pushes deduped');
check(app.includes('if(c.total&&c.done===c.total)smartRequestGap=1500'), 'clean run resets grown request gap');

const etaSrc = app.match(/function fastEtaText\(remaining,times,now\)\{[\s\S]*?\n  \}/)[0];
const fastEtaText = eval('(' + etaSrc.replace('function fastEtaText', 'function') + ')');
check(fastEtaText(40, [0, 30000]) === '~20 min left at current pace', 'ETA from recent pace (40 left @30s = ~20 min)');
check(fastEtaText(2, [0, 5000]) === 'under a minute left at current pace', 'ETA under a minute wording');
check(fastEtaText(10, [1000]) === '' && fastEtaText(0, [0, 1]) === '', 'ETA empty without pace data');

/* --- version + What's new + wiring --- */
check(runtime.includes("window.CJ_VERSION = 'v9.10 · 26 Dec 2026'"), 'version marker v7 · 22 Dec 2026');
check(app.includes('22 Dec 2026 — Fast prices first (v6)'), "What's new entry for v6");
check(pkg.scripts.test.includes('test_fast_prices.mjs'), 'npm test runs fast-prices suite');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
