/* INSIGHT-1 regression tests. Offline only: no network, no Supabase.
   Pure helpers are extracted from the app source and unit-tested with fixtures.
   Run: node test_insight.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const styles = fs.readFileSync('apps-script/Styles.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const pure = app.split('/* INSIGHT-PURE-START */')[1].split('/* INSIGHT-PURE-END */')[0];
const { insightEquity, insightBuckets, insightWeekly, insightBackupAge } =
  new Function(pure + '; return { insightEquity, insightBuckets, insightWeekly, insightBackupAge };')();

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-21T12:00:00Z');
const rows = [
  { coin: 'SOL', setup: '4h pullback', net: 20, r: 2, ms: now - 6 * DAY },
  { coin: 'ETH', setup: '4h pullback', net: -12, r: -1.2, ms: now - 5 * DAY },
  { coin: 'SOL', setup: 'Breakout', net: -5, r: -0.5, ms: now - 2 * DAY },
  { coin: 'BTC', setup: 'Breakout', net: 7, r: 0.7, ms: now - 1 * DAY },
  { coin: 'OLD', setup: 'Breakout', net: 100, r: 3, ms: now - 30 * DAY },
];

/* ---- equity ---- */
const eq = insightEquity(rows);
check(eq.points.length === 6 && eq.points[0] === 0, 'equity starts at zero, one point per trade');
check(near(eq.total, 110) && near(eq.points[4], 10), 'equity cumulative total correct');
check(near(eq.peak, 110) && near(eq.maxDrawdown, 17), 'equity peak and max drawdown from same series');
check(insightEquity([]).total === 0 && insightEquity([]).points.length === 1, 'empty equity is just zero');
check(app.includes('Close 2+ trades to see your equity curve'), 'honest empty state under 2 closed trades');
check(app.includes('role="img" aria-label="') && app.includes('Equity curve over'), 'equity svg has aria summary');
check(app.includes('insight-zero') && app.includes('largest drawdown'), 'zero line and drawdown annotation rendered');

/* ---- R distribution ---- */
const bk = insightBuckets(rows);
check(JSON.stringify(bk.counts) === JSON.stringify([1, 1, 0, 1, 0, 2]), 'bucket counts correct incl boundaries');
check(bk.beyond === 1 && bk.withR === 5, 'one loss beyond -1R counted');
check(insightBuckets([{ net: -5, r: -1 }]).beyond === 0, 'exactly -1R is not beyond -1R');
check(insightBuckets([]).withR === 0, 'empty distribution honest');
check(app.includes('beyond −1R — the stop plan was not the loss taken'), 'beyond -1R wording present');
check(app.includes('No losses beyond −1R'), 'clean wording when stop plan held');
check(app.includes('insight-bar-count'), 'counts labelled, colour not sole encoding');

/* ---- weekly review ---- */
const wk = insightWeekly(rows, now);
check(wk.n === 4 && near(wk.net, 10), 'weekly window excludes 30-day-old trade');
check(near(wk.netR, 1.0) && near(wk.winRatePct, 50), 'weekly net R and win rate');
check(wk.best.coin === 'SOL' && wk.worst.coin === 'ETH', 'weekly best/worst by net £');
check(wk.lesson.includes('ETH') && wk.lesson.includes('-1.20R'), 'lesson names biggest leak beyond -1R');
const wkEmpty = insightWeekly([], now);
check(wkEmpty.n === 0 && wkEmpty.lesson === 'No closed trades this week.', 'weekly empty state');
const wkSetup = insightWeekly([
  { coin: 'SOL', setup: 'Pullback', net: 10, r: 1, ms: now - DAY },
  { coin: 'ETH', setup: 'Pullback', net: 8, r: 0.8, ms: now - 2 * DAY },
  { coin: 'BTC', setup: 'Other', net: -3, r: -0.3, ms: now - 3 * DAY },
], now);
check(wkSetup.lesson.includes('Best setup: Pullback'), 'lesson falls back to best setup by net R');

/* ---- backup reminder ---- */
check(insightBackupAge(null, now).due && insightBackupAge(null, now).label === 'never', 'never exported is due');
check(!insightBackupAge(now, now).due && insightBackupAge(now, now).label === 'today', 'exported today not due');
check(insightBackupAge(now - 15 * DAY, now).due, 'over 14 days is due');
check(!insightBackupAge(now - 14 * DAY, now).due, 'exactly 14 days not yet due');
check((app.match(/markBackupExport\(\); render\(\);/g) || []).length === 3, 'CSV, JSON and backup exports all stamp last-export');
check(app.includes('cjLastExportAt') && app.includes('insight-backup-dismiss'), 'last export in localStorage, reminder dismissible');
check(app.includes('data-action="export-json">Export JSON</button>'), 'reminder reuses existing export action');

/* ---- data definitions / placement / version ---- */
check(app.includes('t.exit == null') && app.includes('c.netPlGbp'), 'closed trades only, net after fees via computeTrade');
check(app.includes('t.closedAt = new Date().toISOString()'), 'close date stamped from v4');
check(app.includes('listHtml += insightPanelHtml();'), 'insight panel placed in Journal after Closed stats');
check(app.indexOf('closedStatsPanel(stats') < app.indexOf('insightPanelHtml();'), 'insight below closed stats');
check(styles.includes('.insight-panel') && styles.includes('.insight-bars'), 'insight styles present');
check((runtime.match(/window\.CJ_VERSION = 'v8.6.1 · 23 Dec 2026'/g) || []).length === 1, 'version v4 single source');
check(app.includes('Insight (v4)') && app.indexOf('Insight (v4)') < app.indexOf('Polish (v3)'), "What's new v4 newest first");
check(pkg.scripts.test.includes('test_insight.mjs'), 'npm test runs insight suite');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
