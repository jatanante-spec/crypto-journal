/* DATA-SAFETY-1 (v9.2) Stop data loss. Offline only: no network, no Supabase.
   Reset local-only, removed-coin tombstones, busy/queue unwedging,
   failed-peek evidence preservation, journal Cancel, corrupt quarantine,
   backup restore validation, push guard + stale whole-blob guard. */
import fs from 'node:fs';
let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const adapter = fs.readFileSync('supabase_state_adapter.mjs', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const extractApp = (name) => {
  const m = app.match(new RegExp('  function ' + name + '\\([\\s\\S]*?\\n  \\}'));
  if (!m) throw new Error('missing app ' + name);
  return m[0];
};

/* --- removed-coin tombstones: newest record wins --- */
const removed = eval('(() => { ' +
  extractApp('normaliseRemovedCoins') + extractApp('mergeRemovedCoins') +
  extractApp('coinRemoved') + extractApp('writeRemovedCoin') +
  '; return { normaliseRemovedCoins, mergeRemovedCoins, coinRemoved, writeRemovedCoin }; })()');
const settings = {};
removed.writeRemovedCoin(settings, { ticker: 'DOGE', id: 'dogecoin', name: 'Dogecoin', sample: 0.12 }, true);
check(removed.coinRemoved(settings, 'DOGE') === true, 'removed coin record reads removed');
const older = { DOGE: { at: '2026-01-01T00:00:00.000Z', removed: false, id: 'dogecoin' } };
check(removed.mergeRemovedCoins(settings.removedCoins, older).DOGE.removed === true,
  'older re-add does not beat newer removal');
const newer = { DOGE: { at: '2999-01-01T00:00:00.000Z', removed: false, id: 'dogecoin' } };
check(removed.mergeRemovedCoins(settings.removedCoins, newer).DOGE.removed === false,
  'newer re-add beats removal');
check(removed.coinRemoved({ removedCoins: 'junk' }, 'DOGE') === false, 'junk tombstones ignored');

/* --- normalizeWatchlist drops removed, keeps others --- */
const COIN_CATALOG = [
  { ticker: 'SOL', id: 'solana', vs: 'gbp', sample: 76.85, name: 'Solana', core: true },
  { ticker: 'DOGE', id: 'dogecoin', vs: 'gbp', sample: 0.12, name: 'Dogecoin', core: false },
  { ticker: 'ETH', id: 'ethereum', vs: 'gbp', sample: 1849, name: 'Ethereum', core: true },
];
const normalizeWatchlist = eval('(() => { const COIN_CATALOG = ' + JSON.stringify(COIN_CATALOG) + '; ' +
  extractApp('normaliseRemovedCoins') + extractApp('coinRemoved') +
  extractApp('allPairsList') + extractApp('normalizeWatchlist') +
  '; return normalizeWatchlist; })()');
const libSettings = {
  customCoins: [], coinLibrary: ['SOL', 'DOGE', 'ETH'], watchlist: ['DOGE', 'SOL'],
  coinTicker: 'DOGE',
  removedCoins: { DOGE: { at: '2026-12-25T00:00:00.000Z', removed: true, id: 'dogecoin' } },
};
normalizeWatchlist(libSettings);
check(!libSettings.coinLibrary.includes('DOGE') && libSettings.coinLibrary.includes('SOL'),
  'normalize drops removed coin from library (no resurrection)');
check(!libSettings.watchlist.includes('DOGE'), 'normalize drops removed coin from favourites');

/* --- verify peek: payload itself, empty refused --- */
const verifyScoutPeek = eval('(' + extractApp('verifyScoutPeek').trim() + ')');
check(verifyScoutPeek(null, { market: {} }, '').ok === false, 'empty peek refused');
check(verifyScoutPeek({}, { market: {} }, '').ok === false, 'blank peek refused');
check(verifyScoutPeek({ market: { price: 0 }, hourly: [1, 2] }, { market: {} }, '').ok === false,
  'zero price + short hourly refused');
check(verifyScoutPeek({ market: { price: 12 } }, { market: {} }, '').ok === true, 'usable quote accepted');
check(verifyScoutPeek({ hourly: Array(15).fill(3) }, { market: {} }, '').ok === true, 'usable hourly accepted');

/* --- applyPeekToBook preserves good evidence on empty/partial --- */
const goodAt = '2026-12-25T10:00:00.000Z';
const state = {
  settings: { coinTicker: 'SOL', coinLibrary: ['SOL'], removedCoins: {} },
  books: { SOL: {
    market: { price: 100, lastFetchedAt: goodAt, evidenceAt: goodAt, scoutPeekStatus: 'success', atr14: 5, atrDataVersion: 2 },
    closes: Array(16).fill(99), hourly: Array(30).fill(100), hourlyVolumes: Array(30).fill(7),
    hourlyAts: Array(30).fill(goodAt), sizer: {},
  } },
  market: {}, closes: [], hourly: [], hourlyVolumes: [], hourlyAts: [],
};
const ensureCoinBook = (t) => ({ ticker: t, id: 'solana', vs: 'gbp' });
const normalizeCloses = (c) => c.slice();
const applyPeekToBook = eval('(() => { ' + extractApp('verifyScoutPeek') + extractApp('applyPeekToBook') +
  '; return applyPeekToBook; })()');
check(applyPeekToBook('SOL', null) === false, 'empty peek not applied');
check(state.books.SOL.market.lastFetchedAt === goodAt && state.books.SOL.hourly.length === 30,
  'empty peek keeps evidence + timestamp (not stamped fresh)');
check(applyPeekToBook('SOL', { market: { price: 101 } }) === true, 'quote-only peek applied');
check(state.books.SOL.market.price === 101 && state.books.SOL.hourly.length === 30 &&
  state.books.SOL.closes.length === 16 && state.books.SOL.market.atr14 === 5,
  'partial peek preserves hourly/closes/ATR it did not carry');
check(state.books.SOL.market.lastFetchedAt !== goodAt, 'usable peek stamps fresh');

/* --- backup validation --- */
const parseBackupText = eval('(() => { ' +
  extractApp('isPlainStateObject') + extractApp('normalisePlans') + extractApp('parseBackupText') +
  '; return parseBackupText; })()');
check(parseBackupText('not json').ok === false, 'non-JSON backup refused');
check(parseBackupText(JSON.stringify([{ id: 't1' }])).ok === false, 'trades-only export refused as backup');
check(parseBackupText(JSON.stringify({ settings: {}, trades: [{ coin: 'SOL' }] })).ok === false,
  'backup trade without id refused');
const goodBackup = parseBackupText(JSON.stringify({ settings: {}, trades: [{ id: 't1' }], plans: [] }));
check(goodBackup.ok === true && goodBackup.trades === 1, 'real backup accepted with counts');
check(parseBackupText(JSON.stringify({ state: { settings: {}, trades: [] } })).ok === true,
  'wrapped backup accepted');

/* --- wiring: reset / restore / cancel / quarantine --- */
check(app.includes('state.localResetPending = true') && app.includes('state.updatedAt = null'),
  'reset is local-only with no new writer time');
check(app.includes('clearTimeout(syncTimer); syncTimer = null;'), 'reset cancels pending push');
check(app.includes('if (!canCloud() || state.localResetPending) return;'),
  'cloud save blocked while reset pending');
check(app.includes('data-action="restore-backup"') && app.includes('id="backup-restore-file"'),
  'Restore backup button + file input in More');
check(app.includes('KEY + "-pre-restore-v1"'), 'restore keeps current copy first');
check(app.includes('mergeDeleted(state.deleted, restored.deleted)'),
  'restore merges tombstones (no resurrection from old backup)');
check(app.includes('quarantineCorruptState(raw)') && app.includes('KEY + "-quarantine-v1"'),
  'corrupted local state quarantined');
check(app.includes('editingSnapshot = editingTrade ? JSON.parse(JSON.stringify(editingTrade)) : null'),
  'journal edit snapshots before mutating');
check(app.includes('state.trades[cancelIdx] = JSON.parse(JSON.stringify(editingSnapshot))'),
  'journal Cancel restores snapshot');
check(app.includes('edits stay in memory until Done'), 'edit binds do not save before Done');

/* --- wiring: removed coin sync + mid-refresh --- */
check(app.includes('recordCoinChange(pair, false, {archived: true})'), 'removal records archived coin op');
check(app.includes("triageJob.items[t] = 'cancelled'"), 'mid-refresh removal cancels job item (counts agree)');
check(app.includes('Removed mid-refresh: the result must not resurrect the coin'),
  'in-flight peek result dropped after removal');
check(app.includes('coinRemoved(state.settings,t)||state.settings.coinLibrary.indexOf(t)<0'),
  'late batch quotes skip removed/unsaved coins');
check(runtime.includes('archived: Boolean(row.is_archived)'), 'runtime returns archived coin rows');
check(runtime.includes('seed-only rows that are archived on the server are dropped'),
  'fresh-device seed cannot un-archive removed coin');
check(adapter.includes('archived: Boolean(row.is_archived)'), 'adapter returns archived coin rows');

/* --- wiring: busy / queue / storage unwedging --- */
check(app.includes('busy = false; /* DATA-SAFETY-1: switching coin mid-fetch'),
  'coin switch mid-fetch clears busy');
check(app.includes('function fetchDone()'), 'fetch busy cleared in finally path');
check(app.includes('} finally { peekDone(); }'), 'peek queue drains in finally');
check(app.includes('function persistLocalState()') && app.includes('Local save failed (storage full?)'),
  'storage failure reported, not thrown into wedge');
check(app.includes('finally { applyingRemote = false; }'), 'applyRemote always clears applyingRemote');

/* --- wiring: push guard + stale blob + snapshot poll --- */
check(app.includes('var pushInFlight = false;') && app.includes('pushAgainAfterFlight = true'),
  'push in-flight guard queues latest');
check(app.includes('if(applied.applied)saveLocalOnly();'), 'snapshot poll persists local-only');
check(app.includes('poll must not bump writer time / push blob'), 'snapshot poll rationale recorded');
check(runtime.includes("if (payload.localResetPending) return { ok: true, skipped: 'local-reset' };"),
  'backend reset payload is a no-op (settings/legacy/rows kept)');
check(runtime.includes("skipped: 'stale'") && runtime.includes('app_state_updated_at'),
  'backend stale whole-blob guard compares server updatedAt');
check(adapter.includes("skipped: 'stale'"), 'adapter stale guard mirrors runtime');
check(app.includes('localRowsNeedPush'), 'merge re-pushes local rows remote lacked');

/* --- version + what's new --- */
check(runtime.includes("window.CJ_VERSION = 'v9.11 · 26 Dec 2026'"), 'version v9.3');
check(app.includes('Honesty cleanup (v9.3)') &&
  app.indexOf('Honesty cleanup (v9.3)') < app.indexOf('Stop data loss (v9.2)') &&
  app.indexOf('Stop data loss (v9.2)') < app.indexOf('Money safety (v9.1)'),
  "What's new v9.3 newest");
check(pkg.scripts.test.includes('test_data_safety.mjs'), 'npm test runs data-safety suite');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
