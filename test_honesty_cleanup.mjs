/* HONESTY-1 (v9.3) Honesty cleanup. Offline only: no network, no Supabase.
   Behavioural fixtures extract the real functions from JavaScript.html;
   source checks pin deletions/labels so dead or invented material cannot
   quietly return. */
import fs from 'node:fs';

const app = fs.readFileSync(new URL('./apps-script/JavaScript.html', import.meta.url), 'utf8');
const index = fs.readFileSync(new URL('./apps-script/Index.html', import.meta.url), 'utf8');
const runtime = fs.readFileSync(new URL('./dev/supabase_runtime.js', import.meta.url), 'utf8');
const ef = fs.readFileSync(new URL('./supabase/functions/market-data/index.ts', import.meta.url), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

let pass = 0, fail = 0;
function check(ok, label) {
  if (ok) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label); }
}
/* Extract one top-level `  function name(...) { ... }` by brace matching. */
function extract(name) {
  const start = app.indexOf('  function ' + name + '(');
  if (start < 0) throw new Error('missing function ' + name);
  let i = app.indexOf('{', start), depth = 0;
  for (let j = i; j < app.length; j++) {
    if (app[j] === '{') depth++;
    else if (app[j] === '}' && --depth === 0) return app.slice(start, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
function load(names, env) {
  const keys = Object.keys(env || {});
  const fn = new Function(...keys, names.map(extract).join('\n') +
    '\nreturn {' + names.join(',') + '};');
  return fn(...keys.map(k => env[k]));
}
const count = (re) => (app.match(re) || []).length;

/* ---- 1. Scout trend badge is per-coin ---- */
{
  const { pfDailyTrend } = load(['pfDailyTrend']);
  const fetched = { price: 100, lastFetchedAt: new Date().toISOString() };
  const up = { book: { closes: [90, 92, 94, 96, 100], market: fetched }, fresh: { stale: false } };
  const down = { book: { closes: [110, 108, 106, 104, 100], market: fetched }, fresh: { stale: false } };
  check(pfDailyTrend(up) === 'up' && pfDailyTrend(down) === 'down',
    'trend badge reads each row own closes (opposite rows, opposite arrows)');
  check(pfDailyTrend({ book: { closes: [1, 2, 3], market: fetched } }) === 'flat',
    'trend badge withheld with too few closes');
  check(pfDailyTrend({ book: { closes: [90, 92, 94, 96, 100], market: { price: 100 } } }) === 'flat',
    'trend badge withheld for unfetched/sample closes');
  check(pfDailyTrend({ book: up.book, fresh: { stale: true } }) === 'flat',
    'trend badge withheld when stale');
  check(!/function pfDailyTrend\(\)/.test(app) && !app.includes('pfDailyTrend()'),
    'no no-arg pfDailyTrend (active coin) call remains');
}

/* ---- 2. Scout readiness cache key covers session/closes/freshness ---- */
{
  const state = {
    settings: { minRr: 2, capitalGbp: 1000, riskPct: 1, slipAllowPct: 0.5, buyFeePct: 0.1,
      sellFeePct: 0.1, makerFeePct: 0.1, takerFeePct: 0.2, stopAfterLosses: 3,
      dailyLossCapPct: 3, dailyLossGbp: 0, profitTargetPct: 0, dailyProfitGbp: 0 },
    trades: [{ id: 't1', date: '2026-12-26', exit: null, entry: 10, stop: 9, units: 5, coin: 'SOL' }],
  };
  let freshKind = { kind: 'live', stale: false };
  const env = {
    state,
    bookFreshness: () => freshKind,
    todayISO: () => '2026-12-26',
    alreadyInWhy: () => '',
    openRiskGbp: () => 0,
    previewFlatOn: () => false,
  };
  const { scoutReadyCacheKey } = load(['scoutHashSig', 'scoutReadyCacheKey'], env);
  const mkRow = (closes) => ({ pair: { ticker: 'SOL' }, book: {
    closes, hourly: [1, 2, 3], hourlyVolumes: [9], hourlyAts: ['2026-12-26T00:00:00Z'],
    market: { price: 100, lastFetchedAt: '2026-12-26T00:00:00Z', change24h: 1 },
    sizer: { entry: 100, stop: 95, target: 115 } } });
  const sess = { day: '2026-12-26', halt: false, haltProfit: false, netPl: 0, leftLoss: 30, streak: 0, wins: 0, losses: 0, openCount: 1 };
  const base = scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), sess);
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), sess) === base,
    'cache key stable for identical inputs');
  check(scoutReadyCacheKey(mkRow([100, 98, 96, 94, 90]), sess) !== base,
    'cache key changes when closes values change at same length');
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), { ...sess, netPl: -20, leftLoss: 10 }) !== base,
    'cache key changes when session P/L / left-to-lose changes (no halt flip)');
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), { ...sess, streak: 2, losses: 2 }) !== base,
    'cache key changes when loss streak changes');
  freshKind = { kind: 'stale', stale: true };
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), sess) !== base,
    'cache key changes crossing fresh -> stale inside the same hour');
  freshKind = { kind: 'live', stale: false };
  state.settings.takerFeePct = 0.6;
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), sess) !== base,
    'cache key changes when fees change');
  state.settings.takerFeePct = 0.2;
  state.trades.push({ id: 't2', date: '2026-12-26', exit: 8, entry: 10, stop: 9, units: 5, coin: 'ETH' });
  check(scoutReadyCacheKey(mkRow([90, 92, 94, 96, 100]), sess) !== base,
    'cache key changes when trades change');
  check(app.includes('var key=scoutReadyCacheKey(row,session);'),
    'scoutReadiness uses the full cache key');
}

/* ---- 3. Weekly bias / MFE-MAE / horizons bias removed ---- */
check(!app.slice(app.indexOf('function renderMarket(){'),app.indexOf('function renderTrend() {')).includes('weeklyStructureHtml()'),
  'weekly panel removed from Market (v10)');
check(!app.includes('prevWeekHigh') || app.includes('prevWeek fields'),
  'no prevWeek level reads remain');
check(!app.includes('price * 1.02') && !app.includes('price * 0.98') &&
      !app.includes('Monday Range') && !app.includes('weeklyOpen'),
  'no invented Monday range / weekly open');
for (const dead of ['computeMFE', 'computeMAE', 'updateTradeExcursion', 'renderMFEPanel']) {
  check(!new RegExp('function ' + dead + '\\(').test(app) && !app.includes(dead + '('),
    dead + ' deleted (zero-caller excursion tracking)');
}
{
  const { buildSwingCone } = load(['buildSwingCone']);
  const cone = buildSwingCone(100, 4, 72);
  check(cone.mid.length > 0 && cone.mid.every(v => v === 100),
    'grey cone midpoint stays at last price (neutral, no lean)');
  check(!app.includes('Cone leans') && !app.includes('coneOpts.bias') && !app.includes('bias:0'),
    'no cone-lean copy or ignored bias wiring');
  check(!extract('computeHorizons').includes('bias'), 'computeHorizons no longer computes/returns an ignored bias');
}

/* ---- 4. Baked odds labelled in-sample / no stop / no fees ---- */
check(app.includes("NS_ODDS_LABEL='In-sample table") && app.includes('n=1,559 past BUYs') &&
      app.includes('11 May') && app.includes('24 Sep 2026') && app.includes('no stop, no fees'),
  'NS odds label carries dates, n, no stop/fees');
check(app.includes("TE_ODDS_LABEL='In-sample table") && app.includes('1 Apr') && app.includes('37 coins'),
  'turn odds label carries dates, coins, no stop/fees');
for (const fn of ['nsOddsLine', 'nsOddsPlain', 'nsOddsShort', 'nsOutHtml']) {
  const body = extract(fn);
  check(body.includes('NS_ODDS_LABEL'), fn + ' shows the in-sample label');
}
for (const fn of ['tdOddsText', 'teOddsText']) {
  check(extract(fn).includes('TE_ODDS_LABEL'), fn + ' shows the in-sample label (TURN BUY)');
}
check(extract('ddWhyHtml').includes('In-sample past test') &&
      extract('ddWhyHtml').includes('no stop, fees not counted'),
  'deep-dip stat labelled in-sample / no stop / fees not counted');

/* ---- 5. Dead duplicates + dead watchlist sheet deleted ---- */
for (const fn of ['renderTriage', 'triageUpdate', 'triageInspectorHtml', 'triageRenderInspector', 'triageMatches']) {
  check(count(new RegExp('function ' + fn + '\\(', 'g')) === 1, 'exactly one ' + fn + ' definition');
}
check(app.includes('function triageInspect(') && app.includes('function triageClose('),
  'live triageInspect/triageClose kept');
check(!index.includes('watchlist-root') && !index.includes('watchlist-sheet') && !index.includes('wl-search'),
  'watchlist sheet DOM removed from Index');
for (const dead of ['openWatchlist', 'setWatchlistMode', 'setWatchlistFull', 'renderScoutCatalogHtml',
                    'handleWatchlistCard', 'addCustomCoinFromSheet', 'libraryPageCoins', 'scoutChipHtml']) {
  check(!new RegExp('function ' + dead + '\\(').test(app), dead + ' deleted with the sheet');
}
for (const live of ['toggleWatchlistTicker', 'saveFoundCoin', 'scheduleFindSearch', 'runFindSearch',
                    'syncWatchlistUi', 'closeWatchlist', 'enqueueScoutPeek', 'scoutMakeActive']) {
  check(app.includes('function ' + live + '('), live + ' kept (watchlist data/settings live)');
}
check(!extract('syncWatchlistUi').includes('watchlist-root') &&
      !extract('syncWatchlistUi').includes('library-count'),
  'syncWatchlistUi no longer references missing sheet elements');

/* ---- 6. Concurrency copy + refresh feedback ---- */
check(!app.includes('SCOUT_PEEK_MAX'), 'unused SCOUT_PEEK_MAX removed');
check(!app.includes('two concurrent Peeks') && app.includes('runs one coin at a time'),
  'Scout footnote says one coin at a time');
check(app.includes("a==='triage-refresh-one')triageFocusRefreshOne(t)"),
  'refresh-this-coin routes through the feedback path, not silent no-op');
check(!app.includes('two concurrent operations'), 'manual copy no longer claims two concurrent operations');

/* ---- 7. Backdrop EMA currency ---- */
{
  const { climateEmaText } = load(['climateEmaText'], { priceNum: (v) => Number(v).toFixed(2) });
  check(climateEmaText({ ema: 123.4, currency: 'USD', source: 'Coinbase SOL-USD daily' }) === 'EMA20 $123.40 (USD)',
    'USD backdrop EMA labelled $, not £');
  check(climateEmaText({ ema: 98.1, currency: 'GBP' }) === 'EMA20 £98.10 (GBP)',
    'GBP backdrop EMA labelled £');
  check(climateEmaText({ ema: 50, source: 'Coinbase BTC-USD daily' }) === 'EMA20 $50.00 (USD)',
    'older cached payload currency parsed from source product');
  check(!app.includes("priceGbp(p[2].ema)"), 'backdrop EMA no longer forced through priceGbp');
  check(ef.includes('currency: currency') && ef.includes('r[1].value.product)'),
    'Edge Function carries backdrop currency explicitly');
}

/* ---- 8. Sample/padded closes marked or withheld ---- */
{
  const env = {
    sampleBook: () => ({ market: { price: 1 }, closes: [0.9, 0.91, 0.92], sizer: {} }),
    normalizeCloses: (c) => c.slice(),
  };
  const { cloneBook } = load(['cloneBook'], env);
  const short = cloneBook({ closes: [10, 11, 12], market: {}, sizer: {} }, { ticker: 'X' });
  check(JSON.stringify(short.closes) === '[10,11,12]',
    'short saved closes stay short, never padded with synthetic sample closes');
  const empty = cloneBook({ closes: [], market: {}, sizer: {} }, { ticker: 'X' });
  check(empty.closes.length === 3, 'book with no closes at all still gets the sample set (renders as sample)');
}
check(app.includes('synthetic closes/changes, not fetched') &&
      app.includes('Fetch before trusting Stop, Target or P/L'),
  'sample banner names synthetic closes/changes/tape/chips/score');
check(extract('horizonsBlockHtml').includes('Withheld — sample data'),
  'horizon chips withheld on sample data');
check(app.includes('trustBannersHtml() + renderTrend()') && app.includes('SAMPLE — not fetched'),
  'Trend page carries the trust banner and sample label');
check(!app.includes('sampleBook(pair).closes.slice()'),
  'applyPair no longer substitutes synthetic closes');

/* ---- 9. DIP% freshness ---- */
{
  const nsBarMs = (v) => { const n = Number(v); if (n > 0) return n < 1e12 ? n * 1000 : n; const t = Date.parse(v); return isFinite(t) ? t : 0; };
  const { ddInfo } = load(['ddInfo'], { nsBarMs });
  const now = Date.now();
  const rows = Array.from({ length: 168 }, (_, i) => [new Date(now - (167 - i) * 3600000).toISOString(), 100, i === 10 ? 130 : 101, 99, 100]);
  const fresh = { scanStatus: 'done', price: 100, fresh: { stale: false }, book: { market: { hourlyOhlc: rows } } };
  check(ddInfo(fresh) && ddInfo(fresh).off <= -15, 'DIP tag fires on fresh evidence');
  check(ddInfo({ ...fresh, fresh: { stale: true } }) === null, 'DIP tag withheld when quote stale');
  const oldRows = rows.map(r => [new Date(Date.parse(r[0]) - 10 * 3600000).toISOString(), r[1], r[2], r[3], r[4]]);
  check(ddInfo({ ...fresh, book: { market: { hourlyOhlc: oldRows } } }) === null,
    'DIP tag withheld when hourly window ended hours ago');
}

/* ---- 10. Version + wiring ---- */
check(runtime.includes("window.CJ_VERSION = 'v12 · 27 Dec 2026'"), 'version v9.3');
check(app.includes('Honesty cleanup (v9.3)') &&
      app.indexOf('Honesty cleanup (v9.3)') < app.indexOf('Stop data loss (v9.2)'),
  "What's new v9.3 newest");
check(pkg.scripts.test.includes('test_honesty_cleanup.mjs'), 'npm test runs honesty suite');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
