/* SERVER-CACHE-1 (v7) regression tests. Offline only: no network, no Supabase.
   Cron auth, coin universe/priority/rotation, cooldown, snapshot merge
   honesty, migration RLS/no-secret, setup SQL, label age.
   Run: node test_server_cache.mjs */
import fs from 'node:fs';

let pass = 0, fail = 0;
const check = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };

const app = fs.readFileSync('apps-script/JavaScript.html', 'utf8');
const runtime = fs.readFileSync('dev/supabase_runtime.js', 'utf8');
const fn = fs.readFileSync('supabase/functions/market-data/index.ts', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261222000001_server_cache_snapshots.sql', 'utf8');
const setup = fs.readFileSync('supabase/server-cache-setup.sql', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

function extract(src, name) {
  const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
  if (!m) throw new Error('missing ' + name);
  return m[0];
}
function extractApp(name) {
  const m = app.match(new RegExp('  function ' + name + '\\([\\s\\S]*?\\n  \\}'));
  if (!m) throw new Error('missing app ' + name);
  return m[0];
}

/* --- cron auth: service role only (v7 exact match + v7.1 verified JWT) --- */
const cronAuthSrc = ['cronProjectRef', 'cronJwtPayload', 'cronAuthOk', 'cronSecretKeyFromJson', 'cronRestHeaders']
  .map((n) => extract(fn, n)).join('\n');
const { cronAuthOk, cronSecretKeyFromJson, cronRestHeaders } =
  eval('(() => { ' + cronAuthSrc + '; return { cronAuthOk, cronSecretKeyFromJson, cronRestHeaders }; })()');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => b64url({ alg: 'HS256', typ: 'JWT' }) + '.' + b64url(payload) + '.fakesig';
const PROJ_URL = 'https://cvwdegezormxxhskojmf.supabase.co';
const serviceJwt = jwt({ iss: 'supabase', ref: 'cvwdegezormxxhskojmf', role: 'service_role', iat: 1, exp: 9999999999 });
check(cronAuthOk('Bearer service-key-123', 'service-key-123', PROJ_URL) === true, 'cron auth accepts exact service-role bearer');
check(cronAuthOk('Bearer user-jwt-456', 'service-key-123', PROJ_URL) === false, 'cron auth rejects regular user JWT');
check(cronAuthOk('service-key-123', 'service-key-123', PROJ_URL) === false, 'cron auth requires Bearer scheme');
check(cronAuthOk('Bearer service-key-123', '', '') === false, 'cron auth fails closed with no key and no project url');
check(cronAuthOk('', 'service-key-123', PROJ_URL) === false, 'cron auth rejects missing header');
/* v7.1 regression: correct dashboard legacy key, injected copy differs. */
check(cronAuthOk('Bearer ' + serviceJwt, 'some-different-injected-value', PROJ_URL) === true,
  'v7.1: verified service_role JWT for this project accepted despite injected mismatch');
check(cronAuthOk('Bearer ' + serviceJwt, '', PROJ_URL) === true,
  'v7.1: service_role JWT accepted even if legacy env missing');
check(cronAuthOk('Bearer ' + jwt({ ref: 'cvwdegezormxxhskojmf', role: 'authenticated', sub: 'u1' }), 'x', PROJ_URL) === false,
  'v7.1: user (authenticated) JWT rejected');
check(cronAuthOk('Bearer ' + jwt({ ref: 'cvwdegezormxxhskojmf', role: 'anon' }), 'x', PROJ_URL) === false,
  'v7.1: anon JWT rejected');
check(cronAuthOk('Bearer ' + jwt({ ref: 'otherprojectref0000', role: 'service_role' }), 'x', PROJ_URL) === false,
  'v7.1: service_role JWT for another project rejected');
check(cronAuthOk('Bearer ' + jwt({ role: 'service_role' }), 'x', PROJ_URL) === false,
  'v7.1: service_role JWT without ref rejected');
check(cronAuthOk('Bearer not.a.jwt', 'x', PROJ_URL) === false, 'v7.1: malformed JWT rejected');
check(cronAuthOk('Bearer ' + serviceJwt, 'x', '') === false, 'v7.1: JWT path fails closed without SUPABASE_URL');
check(cronAuthOk('Bearer ' + serviceJwt, 'x', 'https://example.com') === false,
  'v7.1: JWT path fails closed for non-Supabase url');
check(fn.includes('verify_jwt') && fn.includes('validates the bearer signature'),
  'v7.1: verify_jwt reliance documented in code');
check(fn.includes('operation === "cronRefreshV1"') && fn.includes('cronRefreshV1 requires the service role.'),
  'cronRefreshV1 dispatched behind service-role check');
check(fn.includes('request.headers.get("authorization")') && fn.includes('Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")') &&
  fn.includes('Deno.env.get("SUPABASE_URL")'),
  'cron auth gets injected key and project url');
/* REST key choice: new secret key on apikey only, legacy keeps Bearer. */
check(cronSecretKeyFromJson('{"default":"sb_secret_abc"}') === 'sb_secret_abc', 'secret key parsed from SUPABASE_SECRET_KEYS default');
check(cronSecretKeyFromJson('{"other":"sb_secret_xyz"}') === 'sb_secret_xyz', 'secret key falls back to named sb_secret_ value');
check(cronSecretKeyFromJson('not json') === '' && cronSecretKeyFromJson('') === '', 'secret key parse fails safe');
const secretHeaders = cronRestHeaders({ serviceKey: 'legacy-jwt', secretKey: 'sb_secret_abc' });
check(secretHeaders.apikey === 'sb_secret_abc' && !('Authorization' in secretHeaders),
  'REST prefers secret key on apikey only, no Bearer');
const legacyHeaders = cronRestHeaders({ serviceKey: 'legacy-jwt', secretKey: '' });
check(legacyHeaders.apikey === 'legacy-jwt' && legacyHeaders.Authorization === 'Bearer legacy-jwt',
  'REST legacy fallback keeps apikey + Bearer');
check(fn.includes('cronSecretKeyFromJson(Deno.env.get("SUPABASE_SECRET_KEYS"))'), 'cronEnv reads SUPABASE_SECRET_KEYS');
check(!fn.includes('legacy_state:'), 'cron never writes legacy_state');

/* --- coin universe union + priority --- */
const catalogSrc = fn.match(/const CRON_CATALOG_IDS = \{[^}]*\};/)[0];
const universeSrc = extract(fn, 'cronCoinUniverse');
const helpersSrc = ['cronCleanTicker', 'cronCleanCoinId', 'cronCleanVs'].map((n) => extract(fn, n)).join('\n');
const cronCoinUniverse = eval('(() => { const CRON_MAX_USERS=20, CRON_MAX_COINS_PER_USER=120; ' +
  catalogSrc + helpersSrc + universeSrc + '; return cronCoinUniverse; })()');
const universe = cronCoinUniverse({
  settingsRows: [{ user_id: 'u1', settings: {
    coinLibrary: ['BTC', 'SOL', 'ADA'], watchlist: ['SOL'],
    customCoins: [{ ticker: 'XYZ', id: 'xyz-coin', vs: 'gbp' }], coinTicker: 'BTC', vsCurrency: 'gbp',
  } }],
  coinRows: [
    { user_id: 'u1', ticker: 'ETH', coin_id: 'ethereum', vs_currency: 'gbp', is_favourite: true, is_archived: false },
    { user_id: 'u1', ticker: 'DOGE', coin_id: 'dogecoin', vs_currency: 'gbp', is_favourite: false, is_archived: true },
  ],
  tradeRows: [
    { user_id: 'u1', coin: 'ADA', exit_price: null },
    { user_id: 'u1', coin: 'BTC', exit_price: 40000 },
  ],
  planRows: [
    { user_id: 'u1', coin: 'XYZ', coin_id: 'xyz-coin', vs_currency: 'gbp', status: 'WATCHING' },
    { user_id: 'u1', coin: 'SOL', coin_id: 'solana', vs_currency: 'gbp', status: 'CONVERTED' },
  ],
});
const coins = universe[0].coins;
const byTicker = Object.fromEntries(coins.map((c) => [c.ticker, c]));
check(universe.length === 1 && coins.length === 5, 'universe unions library/custom/coin_library (archived excluded)');
check(byTicker.BTC.id === 'bitcoin' && byTicker.SOL.id === 'solana', 'catalog ids resolved for library tickers');
check(byTicker.ADA.priority === 0, 'open trade is top priority');
check(byTicker.XYZ.priority === 1, 'watching plan outranks favourite');
check(byTicker.SOL.priority === 2 && byTicker.ETH.priority === 2, 'favourites priority 2 (converted plan ignored)');
check(byTicker.BTC.priority === 3, 'closed trade does not boost priority');
check(coins[0].ticker === 'ADA', 'universe sorted by priority');

/* --- evidence rotation --- */
const selectSrc = extract(fn, 'cronSelectEvidence');
const cronSelectEvidence = eval('(() => { const CRON_EVIDENCE_DUE_MS=50*60*1000, CRON_EVIDENCE_PER_RUN=4; ' +
  selectSrc + '; return cronSelectEvidence; })()');
const now = Date.parse('2026-12-22T13:00:00.000Z');
const iso = (minsAgo) => new Date(now - minsAgo * 60000).toISOString();
const slice = cronSelectEvidence([
  { ticker: 'BTC', priority: 3, evidenceAt: iso(70) },
  { ticker: 'ADA', priority: 0, evidenceAt: iso(60) },
  { ticker: 'SOL', priority: 2, evidenceAt: iso(10) },
  { ticker: 'ETH', priority: 2, evidenceAt: null },
  { ticker: 'XRP', priority: 3, evidenceAt: iso(90), nextRetryAt: new Date(now + 600000).toISOString() },
  { ticker: 'LINK', priority: 3, evidenceAt: iso(55) },
], now, 4).map((c) => c.ticker);
check(slice.join(',') === 'ADA,ETH,BTC,LINK', 'due slice: priority first, then oldest; fresh + retry-wait skipped');
const rotate = cronSelectEvidence([
  { ticker: 'ADA', priority: 0, evidenceAt: iso(5) },
  { ticker: 'BTC', priority: 3, evidenceAt: iso(40) },
], now, 1).map((c) => c.ticker);
check(rotate[0] === 'BTC', 'rotation: fresh priority coin cannot starve older coin');

/* --- cooldown --- */
const cronCooldownDecision = eval('(() => { const CRON_COOLDOWN_MS=15*60*1000; ' +
  extract(fn, 'cronCooldownDecision') + '; return cronCooldownDecision; })()');
check(cronCooldownDecision({ cooldown_until: new Date(now + 60000).toISOString() }, now, false).cooling === true,
  'active persisted cooldown blocks run');
check(cronCooldownDecision({ cooldown_until: new Date(now - 60000).toISOString() }, now, false).cooling === false,
  'expired cooldown allows run');
check(Date.parse(cronCooldownDecision(null, now, true).cooldownUntil) === now + 15 * 60000,
  '429 sets 15-minute cooldown');
check(fn.includes('cronClaimLease') && fn.includes('lease_until.is.null'), 'overlap lease claimed conditionally');
check(fn.includes('CRON_TIME_BUDGET_MS = 100 * 1000'), 'run time-boxed well under function limit');
check(fn.includes('batchQuotesV1(byVs[vs], vs)'), 'cron reuses batch quote core');
check(fn.includes('needCloses') && fn.includes('CRON_CLOSES_STALE_MS = 20 * 3600 * 1000'),
  'daily closes refetched only when >20h stale');
check(fn.includes('Server-cache tables missing; apply the v7 migration first.'),
  'missing tables give structured error, not crash');

/* --- migration: RLS, no client writes, no secrets, no scheduling --- */
check(migration.includes('create table if not exists public.market_snapshots'), 'migration creates market_snapshots');
check(migration.includes('primary key (user_id, ticker)'), 'snapshots keyed by user+ticker');
check(migration.includes('alter table public.market_snapshots enable row level security'), 'snapshots RLS enabled');
check(migration.includes('market_snapshots_select_own') && migration.includes('auth.uid() = user_id'),
  'select-own policy only');
check(!/for (insert|update|delete)/i.test(migration), 'no client insert/update/delete policies');
check(migration.includes('revoke all on public.market_snapshots from anon, authenticated') &&
  migration.includes('grant select on public.market_snapshots to authenticated'), 'client grant is select-only');
check(migration.includes('market_refresh_state') && migration.includes('on conflict (id) do nothing'),
  'lease/cooldown singleton seeded idempotently');
const migrationCode = migration.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
check(!migrationCode.includes('cron.schedule') && !migrationCode.includes('vault.') &&
  !migrationCode.includes('pg_cron') && !migrationCode.includes('pg_net'), 'migration does not schedule or touch Vault (db push stays safe)');
check(!/eyJ[A-Za-z0-9_-]{20,}/.test(migration + setup), 'no literal JWT/secret in migration or setup SQL');

/* --- setup SQL: placeholders, vault names, schedule, rollback --- */
check(setup.includes('REPLACE_WITH_PROJECT_URL') && setup.includes('REPLACE_WITH_LEGACY_SERVICE_ROLE_KEY'),
  'setup SQL uses placeholders only');
check(setup.includes("'cj_project_url'") && setup.includes("'cj_service_role_key'"), 'vault secret names defined');
check(setup.includes("'*/5 * * * *'") && setup.includes("'crypto-journal-scout-refresh'"), 'cron every 5 minutes');
check(setup.includes("'cronRefreshV1'") && setup.includes('net.http_post'), 'cron POSTs cronRefreshV1 via pg_net');
check(setup.includes("cron.unschedule('crypto-journal-scout-refresh')"), 'disable/rollback documented in setup SQL');
check(setup.includes('raise exception'), 'setup refuses to run with placeholders present');

/* --- client merge honesty --- */
const state = {
  settings: { coinLibrary: ['BTC', 'SOL'], coinTicker: 'BTC' },
  books: {
    BTC: { market: { price: 100, lastFetchedAt: '2026-12-22T12:00:00.000Z', evidenceAt: '2026-12-22T12:00:00.000Z', scoutPeekStatus: 'success' }, closes: [], hourly: [], hourlyVolumes: [], hourlyAts: [], sizer: { entry: 90 } },
    SOL: { market: { price: 50, lastFetchedAt: '2026-12-22T12:50:00.000Z', scoutPeekStatus: 'failed' }, closes: [], hourly: [], hourlyVolumes: [], hourlyAts: [], sizer: {} },
  },
  market: {}, closes: [], hourly: [], hourlyVolumes: [], hourlyAts: [],
};
const ensureCoinBook = (t) => { state.books[t] = state.books[t] || { market: {}, closes: [], hourly: [], hourlyVolumes: [], hourlyAts: [] }; };
const pairByTicker = (t) => ({ ticker: t, id: t === 'BTC' ? 'bitcoin' : 'solana' });
const normalizeCloses = (c) => c.slice();
const applyMarketSnapshots = eval('(() => { ' +
  extractApp('snapshotMs') + extractApp('effectiveQuoteMs') + extractApp('applyMarketSnapshots') +
  '; return applyMarketSnapshots; })()');
const hourly = Array.from({ length: 30 }, (_, i) => 100 + i);
const hourlyAts = hourly.map((_, i) => new Date(Date.parse('2026-12-22T00:00:00.000Z') + i * 3600000).toISOString());
/* BTC: quote newer than book, evidence older than phone evidence.
   SOL: quote older than phone fetch, evidence newer. */
const merged = applyMarketSnapshots([
  { ticker: 'BTC', coin_id: 'bitcoin', quote: { price: 110, high24h: 115, low24h: 95, change24h: 2, source: 'CoinGecko batch' },
    quote_at: '2026-12-22T12:55:00.000Z',
    evidence: { hourly, hourlyAts, hourlyVolumes: [], closes: hourly.slice(0, 20), atrHourly: 1, atrDataVersion: 2 },
    evidence_at: '2026-12-22T11:00:00.000Z' },
  { ticker: 'SOL', coin_id: 'solana', quote: { price: 999, source: 'CoinGecko batch' },
    quote_at: '2026-12-22T12:40:00.000Z',
    evidence: { hourly, hourlyAts, hourlyVolumes: [], closes: hourly.slice(0, 20), atrHourly: 2, atrDataVersion: 2, source: 'Yahoo hourly OHLC' },
    evidence_at: '2026-12-22T12:55:00.000Z' },
  { ticker: 'DOGE', coin_id: 'dogecoin', quote: { price: 1 }, quote_at: '2026-12-22T12:59:00.000Z' },
]);
check(merged.quoteApplied === 1 && state.books.BTC.market.price === 110, 'newer snapshot quote applied');
check(state.books.BTC.market.lastFetchedAt === '2026-12-22T12:00:00.000Z' &&
  state.books.BTC.market.quoteAt === '2026-12-22T12:55:00.000Z',
  'quote-only merge never advances evidence timestamp');
check(merged.evidenceApplied === 1 && state.books.SOL.hourly.length === 30, 'newer snapshot evidence applied');
check(state.books.SOL.market.price === 50, 'older snapshot quote does not clobber fresher phone price');
check(state.books.SOL.market.evidenceAt === '2026-12-22T12:55:00.000Z' &&
  state.books.SOL.market.scoutPeekStatus === 'success', 'evidence merge stamps evidenceAt and clears failed status');
check(state.books.BTC.sizer.entry === 90, 'merge preserves ticket/draft');
check(merged.latestQuoteAt === '2026-12-22T12:59:00.000Z', 'latest quote time tracked for label');

/* --- label age --- */
let bgSnapshots = { status: 'ready', at: '2026-12-22T12:57:00.000Z', count: 43 };
const ageLabel = (ms) => ms < 45000 ? 'just now' : Math.max(1, Math.round(ms / 60000)) + 'm ago';
const backgroundRefreshLabel = eval('(() => { const STALE_MS=15*60*1000; ' +
  extractApp('snapshotMs') + extractApp('backgroundRefreshLabel') + '; return backgroundRefreshLabel; })()');
check(backgroundRefreshLabel(Date.parse('2026-12-22T13:00:00.000Z')) === 'Background refresh · 3m ago',
  'fresh background label shows age');
check(backgroundRefreshLabel(Date.parse('2026-12-22T13:30:00.000Z')).includes('Background refresh stale'),
  'stale background label warns, phone queue named');
bgSnapshots = { status: 'unavailable', at: '', count: 0 };
check(backgroundRefreshLabel(now).includes('not set up yet'), 'unavailable label is honest about setup');

/* --- wiring: runtime, triggers, fallback, version --- */
check(runtime.includes("method === 'loadMarketSnapshots'"), 'runtime routes loadMarketSnapshots');
check(runtime.includes('/rest/v1/market_snapshots?select='), 'runtime reads snapshots via REST with user session');
check(app.includes('maybeLoadMarketSnapshots()') && app.includes("if (page === \"scout\") maybeLoadMarketSnapshots();"),
  'snapshot load on Scout open / return / pull');
check(app.includes("bgSnapshots={status:'unavailable',at:'',count:0}"),
  'missing table feature-detects to phone queue fallback');
check(app.includes('backgroundRefreshLabel()'), 'Scout progress card shows background label');
check(runtime.includes("window.CJ_VERSION = 'v8.6.1 · 23 Dec 2026'"), 'version marker v7 · 22 Dec 2026');
check(app.includes('22 Dec 2026 — Background refresh auth fix (v7.1)'), "What's new entry for v7.1");
check(app.includes('22 Dec 2026 — Background refresh (v7)'), "What's new entry for v7");
check(app.includes('needs the one-time server setup'), "What's new honest that setup is required");
check(pkg.scripts.test.includes('test_server_cache.mjs'), 'npm test runs server-cache suite');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
