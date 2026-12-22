/* Crypto Journal · Supabase development runtime
 *
 * This file is injected only into the local development build. It supplies:
 *   - a small email/password Auth panel;
 *   - an authenticated REST client using the publishable/anon key;
 *   - a google.script.run-compatible persistence shim for the existing UI;
 *   - a development-only Supabase Edge Function bridge for the existing
 *     market-data methods; the function preserves the Apps Script provider
 *     fallbacks and validation semantics.
 *
 * It is not loaded by the production Apps Script application.
 */
(function () {
  'use strict';

  // Tells the shared app code it is running on Supabase, so messages say "your account"
  // instead of "Google Sheet" (BACKEND-WORDING-1 in JavaScript.html).
  window.CJ_BACKEND = 'supabase';

  // TRUST-1 · single source for the version marker: shown on this sign-in
  // card and read by the app (More → Updates) so they always agree.
  window.CJ_VERSION = 'v8 · 22 Dec 2026';

  /* UNIFY-8 · sign-in + account badge follow the chosen look. The app stores
     the look device-locally and applies body[data-color-theme] on render, but
     this runtime paints first, so apply the same stored look here and let the
     Styles.html token blocks (--panel/--text/--accent/...) do the colours. */
  var CJ_LOOKS = { signal:1, electric:1, graphite:1, obsidian:1, amberNight:1, nightVision:1, paper:1, mono:1 };
  function applyStoredLook() {
    try {
      var look = localStorage.getItem('crypto-scalping-journal-v1-color-theme-v1');
      if (!CJ_LOOKS[look]) look = 'signal';
      if (document.body) {
        document.body.classList.add('command-strip-mode');
        document.body.setAttribute('data-color-theme', look);
      }
    } catch (_) {}
  }
  applyStoredLook();

  var PROJECT_URL = 'https://cvwdegezormxxhskojmf.supabase.co';
  var MARKET_FUNCTION_PATH = '/functions/v1/market-data';
  var KEY_STORAGE = 'crypto-journal-dev-supabase-anon-key-v1';
  var SESSION_STORAGE = 'crypto-journal-dev-supabase-session-v1';
  var ACTIVE_USER_STORAGE = 'crypto-journal-dev-active-user-v1';

  /*
   * This is the public browser key, not a secret. Configure it once here from
   * Supabase Project Settings → API. Never put a service_role key here.
   * Keeping it in the static frontend is normal for Supabase browser clients;
   * RLS and Auth protect the data. The local-storage fallback keeps older
   * development builds working until this file is updated.
   */
  var CONFIGURED_PUBLIC_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN2d2RlZ2V6b3JteHhoc2tvam1mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxOTYzODIsImV4cCI6MjEwNTc3MjM4Mn0.5XKLt5zbmBs8_TZvToO0mO3qx4pk_uMgjVCnuu_109s';
  var session = loadJson(SESSION_STORAGE);
  var anonKey = CONFIGURED_PUBLIC_KEY || localStorage.getItem(KEY_STORAGE) || '';
  if (CONFIGURED_PUBLIC_KEY && localStorage.getItem(KEY_STORAGE) !== CONFIGURED_PUBLIC_KEY) {
    try { localStorage.setItem(KEY_STORAGE, CONFIGURED_PUBLIC_KEY); } catch (_) {}
  }

  // The original Apps Script UI uses device-local keys that are not user-scoped.
  // Clear account-owned local state when changing development accounts, but
  // deliberately preserve the device-only colour palette preference.
  var USER_LOCAL_KEYS = [
    'crypto-scalping-journal-v1',
    'crypto-scalping-journal-v1-coin-library-sync-v1',
    'crypto-scalping-journal-v1-trend-observations-t1',
    'crypto-scalping-journal-v1-continuation-c1',
    'pattern-compass-pc1',
    'candle-reader-cr1'
  ];

  function clearUserLocalData() {
    USER_LOCAL_KEYS.forEach(function (key) {
      try { localStorage.removeItem(key); } catch (_) {}
    });
  }

  function prepareUserLocalData(userId) {
    var previous = localStorage.getItem(ACTIVE_USER_STORAGE) || '';
    if (previous && previous !== userId) clearUserLocalData();
    if (userId) localStorage.setItem(ACTIVE_USER_STORAGE, userId);
  }

  function loadJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function clone(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function objectOrEmpty(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function arrayOrEmpty(value) {
    return Array.isArray(value) ? value : [];
  }

  function nullableNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function nullableText(value) {
    return value === undefined || value === null || value === '' ? null : String(value);
  }

  function currentDate() {
    return new Date().toISOString().slice(0, 10);
  }

  function requireId(value, label) {
    var id = value === undefined || value === null ? '' : String(value);
    if (!id) throw new Error(label + ' is missing its current application id.');
    return id;
  }

  function apiError(body, fallback) {
    if (body && body.message) return body.message;
    if (body && body.msg) return body.msg;
    if (body && body.error_description) return body.error_description;
    if (body && body.error) return body.error;
    if (body && body.error_code) return body.error_code;
    if (typeof body === 'string' && body.trim()) return body.trim();
    return fallback || 'Supabase request failed.';
  }

  // Expired or revoked sessions: forget them and show the sign-in screen
  // instead of leaving the app stuck on repeated "401" errors.
  var sessionExpiredShown = false;
  function handleExpiredSession() {
    session = null;
    try { localStorage.removeItem(SESSION_STORAGE); } catch (_) {}
    if (!sessionExpiredShown && document.body) {
      sessionExpiredShown = true;
      var badge = document.getElementById('cj-supabase-dev-badge');
      if (badge) badge.remove();
      var detail = document.getElementById('cj-supabase-dev-account-detail');
      if (detail) detail.remove();
      if (!document.getElementById('cj-supabase-dev-auth')) authUi('Your session expired. Please sign in again.');
    }
  }

  // Several requests can hit 401 at the same moment (loadJournalState runs
  // three in parallel). Share one refresh call so the same refresh token is
  // never spent multiple times, which Supabase treats as token reuse.
  var refreshInFlight = null;
  function refreshSession() {
    if (!session || !session.refresh_token || !anonKey) return Promise.resolve(false);
    if (refreshInFlight) return refreshInFlight;
    var refreshToken = session.refresh_token;
    refreshInFlight = (async function () {
      try {
        var response = await fetch(PROJECT_URL + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { apikey: anonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken })
        });
        var text = await response.text();
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (_) { body = null; }
        if (!response.ok || !body || !body.access_token) {
          // 4xx = refresh token invalid/expired/revoked. Network or 5xx errors
          // keep the session so a temporary outage does not sign the user out.
          if (response.status >= 400 && response.status < 500) handleExpiredSession();
          return false;
        }
        session = body;
        saveJson(SESSION_STORAGE, session);
        return true;
      } catch (_) {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  // Refresh shortly before the access token expires rather than waiting for
  // a request to fail first.
  async function ensureFreshSession() {
    if (!session || !session.access_token) return;
    var expiresAt = Number(session.expires_at || 0);
    if (expiresAt && expiresAt - Math.floor(Date.now() / 1000) < 60) await refreshSession();
  }

  async function request(path, options, retried) {
    if (!anonKey) throw new Error('The development site has not been configured with its public Supabase key yet.');
    options = options || {};
    if (!retried && path.indexOf('/auth/v1/logout') !== 0) await ensureFreshSession();
    var headers = new Headers(options.headers || {});
    headers.set('apikey', anonKey);
    if (session && session.access_token) headers.set('Authorization', 'Bearer ' + session.access_token);
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

    var timeoutMs = options.timeoutMs || (path.indexOf(MARKET_FUNCTION_PATH) === 0 ? 45000 : 30000);
    var fetchOptions = Object.assign({}, options, { headers: headers });
    delete fetchOptions.timeoutMs;
    if (!fetchOptions.signal && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) fetchOptions.signal = AbortSignal.timeout(timeoutMs); // FAST-PRICES-1: no request hangs forever
    var response = await fetch(PROJECT_URL + path, fetchOptions);
    var text = await response.text();
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }

    var hadSession = !!session;
    if (response.status === 401 && !retried && session && await refreshSession()) {
      return request(path, options, true);
    }
    if (response.status === 401 && hadSession && path.indexOf('/auth/v1/logout') !== 0) {
      handleExpiredSession();
      throw new Error('Your session expired. Please sign in again.');
    }
    if (!response.ok) throw new Error(response.status + ': ' + apiError(body, response.statusText));
    return body;
  }

  async function signIn(email, password) {
    if (!anonKey) throw new Error('The development site has not been configured with its public Supabase key yet.');
    var response = await fetch(PROJECT_URL + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    var text = await response.text();
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!response.ok || !body || !body.access_token) {
      throw new Error(apiError(body, 'Supabase sign-in failed (HTTP ' + response.status + ').'));
    }
    prepareUserLocalData(body.user && body.user.id);
    session = body;
    saveJson(SESSION_STORAGE, session);
    localStorage.setItem(KEY_STORAGE, anonKey);
  }

  async function signUp(email, password) {
    if (!anonKey) throw new Error('The development site has not been configured with its public Supabase key yet.');
    var response = await fetch(PROJECT_URL + '/auth/v1/signup', {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    var text = await response.text();
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!response.ok || !body || !body.user) {
      throw new Error(apiError(body, 'Supabase account creation failed (HTTP ' + response.status + ').'));
    }

    // If email confirmation is disabled, Supabase returns a session and the
    // new user can enter the app immediately. Otherwise ask them to confirm
    // the email and then use the normal Sign in button.
    if (body.access_token) {
      prepareUserLocalData(body.user.id);
      session = body;
      saveJson(SESSION_STORAGE, session);
      localStorage.setItem(KEY_STORAGE, anonKey);
      return { signedIn: true };
    }
    return { signedIn: false, confirmationRequired: true };
  }

  async function signOut() {
    try {
      if (session && session.access_token) {
        await request('/auth/v1/logout', { method: 'POST' });
      }
    } catch (_) {}
    clearUserLocalData();
    localStorage.removeItem(ACTIVE_USER_STORAGE);
    session = null;
    localStorage.removeItem(SESSION_STORAGE);
    window.location.reload();
  }

  function currentUserId() {
    if (!session || !session.user || !session.user.id) {
      throw new Error('Sign in before loading or saving Supabase data.');
    }
    return session.user.id;
  }

  function eq(value) {
    return encodeURIComponent('eq.' + String(value));
  }

  function inOrder(value) {
    return encodeURIComponent(value);
  }

  function tradeToRow(trade, userId) {
    return {
      user_id: userId,
      source_id: requireId(trade && trade.id, 'Journal trade'),
      trade_date: trade.date || currentDate(),
      opened_at: nullableText(trade.openedAt),
      coin: String(trade.coin || '').toUpperCase() || 'UNKNOWN',
      side: String(trade.side || 'Buy'),
      entry: nullableNumber(trade.entry),
      stop: nullableNumber(trade.stop),
      target: nullableNumber(trade.target),
      size_gbp: nullableNumber(trade.sizeGbp),
      units: nullableNumber(trade.units),
      exit_price: nullableNumber(trade.exit),
      fee_kind: nullableText(trade.feeKind),
      followed_stop: nullableText(trade.followedStop),
      notes: nullableText(trade.notes),
      setup: nullableText(trade.setup),
      limit_kind: nullableText(trade.limitKind),
      stage: nullableText(trade.stage),
      gate_stamp: trade.gateStamp == null ? null : clone(trade.gateStamp),
      decision1: trade.decision1 == null ? null : clone(trade.decision1),
      raw_data: clone(trade)
    };
  }

  function planToRow(plan, userId) {
    return {
      user_id: userId,
      source_id: requireId(plan && plan.id, 'Saved Plan'),
      coin: String(plan.coin || '').toUpperCase() || 'UNKNOWN',
      coin_id: nullableText(plan.coinId),
      vs_currency: String(plan.vsCurrency || 'gbp').toLowerCase(),
      setup: nullableText(plan.setup),
      status: String(plan.status || 'WATCHING').toUpperCase(),
      entry: nullableNumber(plan.entry),
      stop: nullableNumber(plan.stop),
      target: nullableNumber(plan.target),
      risk_gbp: nullableNumber(plan.riskGbp),
      reward_risk: nullableNumber(plan.rewardRisk),
      position_gbp: nullableNumber(plan.positionGbp),
      note: nullableText(plan.note),
      snapshot: plan.snapshot == null ? null : clone(plan.snapshot),
      linked_trade_id: null,
      converted_at: nullableText(plan.convertedAt),
      raw_data: clone(plan)
    };
  }

  function tradeFromRow(row) {
    var out = objectOrEmpty(clone(row.raw_data));
    if (!out.id) out.id = row.source_id || row.id;
    if (!out.date) out.date = row.trade_date;
    if (out.openedAt == null && row.opened_at != null) out.openedAt = row.opened_at;
    if (!out.coin) out.coin = row.coin;
    if (!out.side) out.side = row.side;
    if (out.entry == null) out.entry = row.entry;
    if (out.stop == null) out.stop = row.stop;
    if (out.target == null) out.target = row.target;
    if (out.sizeGbp == null) out.sizeGbp = row.size_gbp;
    if (out.units == null) out.units = row.units;
    if (out.exit == null) out.exit = row.exit_price;
    if (out.feeKind == null) out.feeKind = row.fee_kind;
    if (out.followedStop == null) out.followedStop = row.followed_stop;
    if (out.notes == null) out.notes = row.notes;
    if (out.setup == null) out.setup = row.setup;
    if (out.limitKind == null) out.limitKind = row.limit_kind;
    if (out.stage == null) out.stage = row.stage;
    if (out.gateStamp == null && row.gate_stamp != null) out.gateStamp = clone(row.gate_stamp);
    if (out.decision1 == null && row.decision1 != null) out.decision1 = clone(row.decision1);
    return out;
  }

  function planFromRow(row) {
    var out = objectOrEmpty(clone(row.raw_data));
    if (!out.id) out.id = row.source_id || row.id;
    if (!out.coin) out.coin = row.coin;
    if (!out.coinId) out.coinId = row.coin_id || '';
    if (!out.vsCurrency) out.vsCurrency = row.vs_currency || 'gbp';
    if (!out.setup && row.setup != null) out.setup = row.setup;
    if (!out.status) out.status = row.status || 'WATCHING';
    if (out.entry == null) out.entry = row.entry;
    if (out.stop == null) out.stop = row.stop;
    if (out.target == null) out.target = row.target;
    if (out.riskGbp == null) out.riskGbp = row.risk_gbp;
    if (out.rewardRisk == null) out.rewardRisk = row.reward_risk;
    if (out.positionGbp == null) out.positionGbp = row.position_gbp;
    if (out.note == null) out.note = row.note;
    if (out.snapshot == null && row.snapshot != null) out.snapshot = clone(row.snapshot);
    if (out.convertedAt == null && row.converted_at != null) out.convertedAt = row.converted_at;
    return out;
  }

  var TRADE_DELETED_KEEP = 500;

  function tradeDeletedMap(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).slice(-TRADE_DELETED_KEEP).forEach(function (id) {
      var key = String(id).slice(0, 120);
      if (!key || key === '__n') return;
      var value = raw[id];
      out[key] = { at: value && value.at ? String(value.at).slice(0, 40) : '' };
    });
    return out;
  }

  function mergeDeletedTrades(a, b) {
    var out = tradeDeletedMap(a), right = tradeDeletedMap(b);
    Object.keys(right).forEach(function (id) { out[id] = right[id]; });
    var ids = Object.keys(out);
    if (ids.length > TRADE_DELETED_KEEP) {
      ids.sort(function (x, y) { return String(out[y].at || '').localeCompare(String(out[x].at || '')); });
      var keep = {};
      ids.slice(0, TRADE_DELETED_KEEP).forEach(function (id) { keep[id] = out[id]; });
      out = keep;
    }
    return out;
  }

  var PLAN_DELETED_KEEP = 500;

  function planDeletedMap(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).slice(-PLAN_DELETED_KEEP).forEach(function (id) {
      var key = String(id).slice(0, 120);
      if (!key || key === '__n') return;
      var value = raw[id];
      out[key] = { at: value && value.at ? String(value.at).slice(0, 40) : '' };
    });
    return out;
  }

  function mergeDeletedPlans(a, b) {
    var out = planDeletedMap(a), right = planDeletedMap(b);
    Object.keys(right).forEach(function (id) { out[id] = right[id]; });
    var ids = Object.keys(out);
    if (ids.length > PLAN_DELETED_KEEP) {
      ids.sort(function (x, y) { return String(out[y].at || '').localeCompare(String(out[x].at || '')); });
      var keep = {};
      ids.slice(0, PLAN_DELETED_KEEP).forEach(function (id) { keep[id] = out[id]; });
      out = keep;
    }
    return out;
  }

  function dropDeletedPlanRows(plans, deletedPlans) {
    var map = planDeletedMap(deletedPlans);
    return arrayOrEmpty(plans).filter(function (plan) {
      return plan && !Object.prototype.hasOwnProperty.call(map, String(plan.id));
    });
  }

  function coinToRow(coin, userId) {
    var ticker = String(coin.ticker || '').toUpperCase();
    if (!ticker) throw new Error('A coin-library row is missing ticker.');
    return {
      user_id: userId,
      ticker: ticker,
      coin_id: nullableText(coin.id || coin.coinId),
      vs_currency: String(coin.vs || coin.vsCurrency || 'gbp').toLowerCase(),
      name: nullableText(coin.name || ticker),
      sample_price: nullableNumber(coin.sample),
      is_favourite: Boolean(coin.favourite),
      is_archived: Boolean(coin.archived),
      raw_data: clone(coin)
    };
  }

  function coinFromRow(row) {
    var raw = objectOrEmpty(clone(row.raw_data));
    return Object.assign(raw, {
      ticker: String(raw.ticker || row.ticker).toUpperCase(),
      id: raw.id || row.coin_id || '',
      name: raw.name || row.name || row.ticker,
      sample: raw.sample == null ? row.sample_price : raw.sample,
      vs: raw.vs || row.vs_currency || 'gbp',
      favourite: raw.favourite == null ? Boolean(row.is_favourite) : Boolean(raw.favourite)
    });
  }

  function legacyFromPayload(payload) {
    return Object.assign({}, clone(objectOrEmpty(payload.legacyState)), {
      stateVersion: 1,
      sizer: clone(payload.sizer || {}),
      market: clone(payload.market || {}),
      closes: clone(arrayOrEmpty(payload.closes)),
      hourly: clone(arrayOrEmpty(payload.hourly)),
      hourlyVolumes: clone(arrayOrEmpty(payload.hourlyVolumes)),
      hourlyAts: clone(arrayOrEmpty(payload.hourlyAts)),
      books: clone(objectOrEmpty(payload.books)),
      deleted: clone(objectOrEmpty(payload.deleted)),
      deletedPlans: clone(objectOrEmpty(payload.deletedPlans))
    });
  }

  async function loadJournalState() {
    var userId = currentUserId();
    var results = await Promise.all([
      request('/rest/v1/user_settings?select=user_id,settings,legacy_state,state_version,app_state_updated_at,updated_at&user_id=' + eq(userId)),
      request('/rest/v1/journal_trades?select=*&user_id=' + eq(userId) + '&order=' + inOrder('created_at.asc')),
      request('/rest/v1/saved_plans?select=*&user_id=' + eq(userId) + '&order=' + inOrder('created_at.asc'))
    ]);
    var settings = results[0] && results[0][0] ? results[0][0] : {};
    var legacy = objectOrEmpty(settings.legacy_state),deletedPlans=planDeletedMap(legacy.deletedPlans),deletedTrades=tradeDeletedMap(legacy.deleted);
    return {
      updatedAt: settings.app_state_updated_at || null,
      settings: clone(objectOrEmpty(settings.settings)),
      sizer: clone(objectOrEmpty(legacy.sizer)),
      market: clone(objectOrEmpty(legacy.market)),
      trades: arrayOrEmpty(results[1]).map(tradeFromRow).filter(function (trade) { return !deletedTrades[String(trade.id)]; }),
      plans: dropDeletedPlanRows(arrayOrEmpty(results[2]).map(planFromRow),deletedPlans),
      deletedPlans: deletedPlans,
      closes: clone(arrayOrEmpty(legacy.closes)),
      hourly: clone(arrayOrEmpty(legacy.hourly)),
      hourlyVolumes: clone(arrayOrEmpty(legacy.hourlyVolumes)),
      hourlyAts: clone(arrayOrEmpty(legacy.hourlyAts)),
      books: clone(objectOrEmpty(legacy.books)),
      deleted: clone(objectOrEmpty(legacy.deleted))
    };
  }

  // Delete tombstoned rows in a few batched requests (source_id=in.(...))
  // instead of one DELETE per id. Previously every save could fire up to
  // 1,000 parallel requests once the tombstone lists filled up.
  var DELETE_BATCH = 80;
  function pgQuote(value) {
    return '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }
  async function deleteBySourceIds(table, userId, ids) {
    ids = arrayOrEmpty(ids).filter(Boolean);
    for (var i = 0; i < ids.length; i += DELETE_BATCH) {
      var chunk = ids.slice(i, i + DELETE_BATCH);
      await request('/rest/v1/' + table + '?user_id=' + eq(userId) +
        '&source_id=' + encodeURIComponent('in.(' + chunk.map(pgQuote).join(',') + ')'), {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
      });
    }
  }

  async function saveJournalState(payload) {
    var userId = currentUserId();
    payload = payload || {};
    var existingSettings = await request('/rest/v1/user_settings?select=legacy_state&user_id=' + eq(userId));
    var existingLegacy = existingSettings && existingSettings[0] ? objectOrEmpty(existingSettings[0].legacy_state) : {};
    // Trade tombstones must be merged server-side. A stale tab/device must
    // never be able to write an empty deleted map and resurrect a Journal row.
    var deletedTrades = mergeDeletedTrades(existingLegacy.deleted, payload.deleted);
    var deletedPlans = mergeDeletedPlans(existingLegacy.deletedPlans, payload.deletedPlans);
    var safePayload = Object.assign({}, payload, { deleted: deletedTrades, deletedPlans: deletedPlans });

    await request('/rest/v1/user_settings?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        settings: clone(objectOrEmpty(safePayload.settings)),
        legacy_state: legacyFromPayload(safePayload),
        state_version: 1,
        app_state_updated_at: safePayload.updatedAt || new Date().toISOString()
      })
    });

    var trades = arrayOrEmpty(safePayload.trades).filter(Boolean).map(function (trade) { return tradeToRow(trade, userId); });
    if (trades.length) {
      await request('/rest/v1/journal_trades?on_conflict=user_id,source_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(trades)
      });
    }

    var plans = dropDeletedPlanRows(safePayload.plans, deletedPlans).filter(Boolean).map(function (plan) { return planToRow(plan, userId); });
    if (plans.length) {
      await request('/rest/v1/saved_plans?on_conflict=user_id,source_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(plans)
      });
    }

    var deletedIds = Object.keys(planDeletedMap(deletedPlans));
    await deleteBySourceIds('saved_plans', userId, deletedIds);

    // Journal deletion is separate from Saved Plan deletion. Only explicit
    // Journal tombstones reach this loop; linked trades are never touched by
    // deleting a Saved Plan.
    var deletedTradeIds = Object.keys(tradeDeletedMap(deletedTrades));
    await deleteBySourceIds('journal_trades', userId, deletedTradeIds);
    return { ok: true, updatedAt: safePayload.updatedAt || new Date().toISOString() };
  }

  async function deleteSavedPlan(sourceId) {
    var userId = currentUserId();
    var id = requireId(sourceId, 'Saved Plan');
    await request('/rest/v1/saved_plans?user_id=' + eq(userId) + '&source_id=' + eq(id), {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' }
    });
    return { ok: true, sourceId: id };
  }

  async function callMarketFunction(operation, args) {
    var body = await request(MARKET_FUNCTION_PATH, {
      method: 'POST',
      body: JSON.stringify({ operation: operation, args: args || [] })
    });
    if (!body || !body.ok) throw new Error(apiError(body, 'Market-data function failed.'));
    return body.result;
  }

  async function syncCoinLibrary(requestPayload) {
    var userId = currentUserId();
    requestPayload = requestPayload || {};
    var byTicker = {};
    arrayOrEmpty(requestPayload.seed).forEach(function (coin) { byTicker[String(coin.ticker || '').toUpperCase()] = coin; });
    arrayOrEmpty(requestPayload.operations).forEach(function (coin) { byTicker[String(coin.ticker || '').toUpperCase()] = coin; });
    var pending = Object.keys(byTicker).map(function (ticker) { return byTicker[ticker]; }).filter(function (coin) { return coin && coin.ticker; });

    if (pending.length) {
      await request('/rest/v1/coin_library?on_conflict=user_id,ticker', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(pending.map(function (coin) { return coinToRow(coin, userId); }))
      });
    }

    var rows = await request('/rest/v1/coin_library?select=*&user_id=' + eq(userId) + '&order=' + inOrder('created_at.asc'));
    return {
      version: 1,
      coins: arrayOrEmpty(rows).map(coinFromRow),
      ack: arrayOrEmpty(requestPayload.operations).map(function (operation) { return operation.token; }).filter(Boolean)
    };
  }

  /* SERVER-CACHE-1 (v7) · read own server-cache snapshots (RLS select-own).
     Missing table / not set up yet rejects, and the app feature-detects that
     and keeps the phone-side queue. Read-only: no client writes exist. */
  async function loadMarketSnapshots() {
    var userId = currentUserId();
    var rows = await request('/rest/v1/market_snapshots?select=ticker,coin_id,quote,quote_at,evidence,evidence_at,hourly_bar_at,status,error,next_retry_at,updated_at&user_id=' + eq(userId) + '&order=' + inOrder('quote_at.desc.nullslast') + '&limit=200');
    return { version: 1, rows: arrayOrEmpty(rows) };
  }

  async function dispatch(method, args) {
    if (!session || !session.access_token) {
      throw new Error('Sign in to load data and fetch prices.');
    }
    if (method === 'loadJournalState') return loadJournalState();
    if (method === 'saveJournalState') return saveJournalState(args[0] || {});
    if (method === 'deleteSavedPlan') return deleteSavedPlan(args[0]);
    if (method === 'syncCoinLibrary') return syncCoinLibrary(args[0] || {});
    if (method === 'loadMarketSnapshots') return loadMarketSnapshots();
    if (method === 'searchCoins' || method === 'peekLive' || method === 'fetchLive' || method === 'batchQuotesV1') {
      return callMarketFunction(method, args);
    }
    throw new Error('Unsupported development backend method: ' + method);
  }

  function makeRunner(config) {
    config = config || {};
    var target = {
      withSuccessHandler: function (handler) {
        return makeRunner(Object.assign({}, config, { success: handler }));
      },
      withFailureHandler: function (handler) {
        return makeRunner(Object.assign({}, config, { failure: handler }));
      }
    };
    return new Proxy(target, {
      get: function (object, property) {
        if (property in object) return object[property];
        return function () {
          var args = Array.prototype.slice.call(arguments);
          Promise.resolve().then(function () { return dispatch(property, args); }).then(function (value) {
            if (typeof config.success === 'function') config.success(value);
          }).catch(function (error) {
            if (typeof config.failure === 'function') config.failure({ message: error.message || String(error) });
            else console.error(error);
          });
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  try {
    Object.defineProperty(window.google.script, 'run', {
      configurable: true,
      get: function () { return makeRunner({}); }
    });
  } catch (_) {
    window.google.script.run = makeRunner({});
  }

  function authUi(initialMessage) {
    applyStoredLook();
    var root = document.createElement('div');
    root.id = 'cj-supabase-dev-auth';
    root.innerHTML = '<style>' +
      '#cj-supabase-dev-auth{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,8,12,.88);background:color-mix(in srgb,var(--bg,#0b0e13) 88%,transparent);font:15px/1.45 system-ui,sans-serif;color:var(--text,#f4f7fb)}' +
      '#cj-supabase-dev-auth .cj-card{width:min(440px,100%);padding:24px;border:1px solid var(--line,#303b4b);border-radius:24px;background:var(--panel,#151a23);box-shadow:0 20px 70px #0008}' +
      '#cj-supabase-dev-auth h2{margin:0 0 8px;font-size:22px}' +
      '#cj-supabase-dev-auth p{color:var(--muted,#a9b4c2);margin:6px 0 14px}' +
      '#cj-supabase-dev-auth label{display:block;margin:12px 0 5px;color:var(--muted,#a9b4c2);font-size:13px}' +
      '#cj-supabase-dev-auth input{display:block;width:100%;box-sizing:border-box;padding:12px 14px;min-height:44px;border:1px solid var(--line,#303b4b);border-radius:14px;font-size:16px;background:var(--input,#0d1118);color:var(--text,#f4f7fb)}' +
      '#cj-supabase-dev-auth .cj-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}' +
      '#cj-supabase-dev-auth button{padding:11px 20px;min-height:44px;border:1px solid var(--accent,#ffbd4a);border-radius:999px;background:var(--accent,#ffbd4a);color:var(--on-accent,#241a00);font-weight:700;cursor:pointer}' +
      '#cj-supabase-dev-auth button.cj-secondary{border-color:var(--line,#303b4b);background:var(--panel-2,#1c2430);color:var(--text,#f4f7fb)}' +
      '#cj-supabase-dev-auth .cj-status{min-height:23px;margin-top:12px;color:var(--yellow,#ffbd4a);white-space:pre-wrap}' +
      '#cj-supabase-dev-auth .cj-small{font-size:12.5px;color:var(--muted,#a9b4c2);margin-top:14px}' +
      '</style>' +
      '<div class="cj-card"><h2 id="cj-sb-title">Crypto Journal</h2>' +
      '<p class="cj-small" style="margin:0 0 4px">' + window.CJ_VERSION + '</p>' +
      '<p>Sign in with your own Supabase account, or create one for this development Journal.</p>' +
      '<label for="cj-sb-email">Email</label><input id="cj-sb-email" type="email" autocomplete="username" placeholder="you@example.com">' +
      '<label for="cj-sb-password">Password</label><input id="cj-sb-password" type="password" autocomplete="current-password">' +
      '<div class="cj-actions"><button id="cj-sb-signin">Sign in</button><button id="cj-sb-signup" class="cj-secondary">Create account</button></div>' +
      '<div id="cj-sb-status" class="cj-status" role="status" aria-live="polite"></div>' +
      '<div class="cj-small">This development site uses the configured public Supabase key behind the scenes. It is safe for a browser client; never use a service-role key. Your Journal, Saved Plans and coin preferences remain separated by your Supabase account.</div></div>';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cj-sb-title');
    document.body.appendChild(root);
    /* HARD-LOCK-1 · Signed out means signed out (John's choice, as for ReelRoom):
       everything behind the sign-in card is inert and hidden from assistive tech,
       keyboard focus is trapped in the card, and app key handlers never see keys
       typed here. New top-level nodes (the app renders after this runtime, and
       the install button is appended later) are locked as they appear. */
    window.CJ_SIGNED_OUT = true;
    function lockNode(node) {
      if (!node || node === root || node.nodeType !== 1) return;
      try { node.inert = true; } catch (_) {}
      if (node.setAttribute) {
        node.setAttribute('inert', '');
        node.setAttribute('aria-hidden', 'true');
      }
    }
    function lockBackground() {
      var kids = document.body && document.body.children;
      if (!kids) return;
      for (var i = 0; i < kids.length; i++) lockNode(kids[i]);
    }
    lockBackground();
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(lockBackground).observe(document.body, { childList: true });
    }
    if (document.addEventListener) document.addEventListener('keydown', function (event) {
      /* Capture phase, registered before the app script loads: stop app
         shortcuts/dialog handlers from acting on keys meant for sign-in. */
      event.stopImmediatePropagation();
      if (event.key === 'Escape') { event.preventDefault(); return; }
      if (event.key !== 'Tab') return;
      var focusable = root.querySelectorAll
        ? Array.prototype.slice.call(root.querySelectorAll('input, button'))
            .filter(function (el) { return !el.disabled; })
        : [];
      if (!focusable.length) { event.preventDefault(); return; }
      var first = focusable[0], last = focusable[focusable.length - 1];
      var active = document.activeElement;
      if (event.shiftKey && (active === first || focusable.indexOf(active) < 0)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (active === last || focusable.indexOf(active) < 0)) {
        event.preventDefault(); first.focus();
      }
    }, true);
    if (document.addEventListener) document.addEventListener('focusin', function (event) {
      if (root.contains && !root.contains(event.target)) {
        var email = document.getElementById('cj-sb-email');
        if (email && email.focus) email.focus();
      }
    }, true);
    var emailInput = document.getElementById('cj-sb-email');
    var passwordInput = document.getElementById('cj-sb-password');
    var status = document.getElementById('cj-sb-status');
    if (initialMessage) status.textContent = initialMessage;

    async function authenticate(mode) {
      var email = emailInput.value.trim();
      var password = passwordInput.value;
      if (!anonKey) {
        status.textContent = 'The development site still needs its public Supabase key configured once in dev/supabase_runtime.js.';
        return;
      }
      if (!email || !password) {
        status.textContent = 'Enter your email and password.';
        return;
      }
      if (mode === 'signup' && password.length < 6) {
        status.textContent = 'Use a password of at least 6 characters.';
        return;
      }
      status.textContent = mode === 'signup' ? 'Creating account…' : 'Signing in…';
      try {
        if (mode === 'signup') {
          var result = await signUp(email, password);
          if (result.signedIn) {
            window.location.reload();
          } else {
            status.textContent = 'Account created. Check your email to confirm it, then use Sign in.';
          }
        } else {
          await signIn(email, password);
          window.location.reload();
        }
      } catch (error) {
        status.textContent = error.message || String(error);
      }
    }

    document.getElementById('cj-sb-signin').addEventListener('click', function () { authenticate('signin'); });
    document.getElementById('cj-sb-signup').addEventListener('click', function () { authenticate('signup'); });
    passwordInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') authenticate('signin');
    });
    if (emailInput && emailInput.focus) emailInput.focus();
  }

  function showSignedInBadge() {
    applyStoredLook();
    var badge = document.createElement('button');
    badge.id = 'cj-supabase-dev-badge';
    badge.type = 'button';
    badge.setAttribute('aria-label', 'Open signed-in development account');
    badge.setAttribute('aria-expanded', 'false');
    badge.innerHTML = '<span class="cj-account-avatar">CT<i></i></span><span class="cj-account-label">Account</span>';
    badge.title = 'Signed in as ' + ((session && session.user && session.user.email) || 'development account');

    var detail = document.createElement('div');
    detail.id = 'cj-supabase-dev-account-detail';
    detail.hidden = true;
    detail.innerHTML = '<span class="cj-account-live-dot"></span><span class="cj-account-identity"><b>Signed in</b><small>' +
      escapeHtml((session && session.user && session.user.email) || 'development account') +
      ' · Supabase development</small></span><button type="button" class="cj-account-signout">Sign out</button>';

    var style = document.createElement('style');
    style.textContent =
      '#cj-supabase-dev-badge{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:0 0 auto;min-width:40px;min-height:40px;padding:8px 12px;border:1px solid var(--green,#49e6a6);border-radius:999px;background:var(--green-bg,#103a2a);color:var(--green,#49e6a6);font:700 11px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap}' +
      '#cj-supabase-dev-badge:hover,#cj-supabase-dev-badge:focus-visible{border-color:var(--green,#49e6a6);outline:2px solid var(--accent,#ffbd4a);outline-offset:2px}' +
      '#cj-supabase-dev-badge .cj-account-avatar{position:relative;display:inline-grid;place-items:center;width:19px;height:19px;flex:0 0 19px!important;min-width:19px!important;border-radius:50%;background:var(--panel-2,#1c2430);color:var(--green,#49e6a6);font-size:8px;letter-spacing:.02em;opacity:1!important;overflow:visible!important;white-space:normal!important}' +
      '#cj-supabase-dev-badge .cj-account-avatar i{position:absolute;right:-1px;bottom:0;width:6px;height:6px;border:1px solid var(--green-bg,#103a2a);border-radius:50%;background:var(--green,#49e6a6)}' +
      '#cj-supabase-dev-badge .cj-account-label{flex:0 0 auto!important;min-width:auto!important;font-size:10px;opacity:1!important;overflow:visible!important;white-space:nowrap!important}' +
      '#cj-supabase-dev-account-detail{display:flex;align-items:center;gap:8px;flex:1 0 100%;order:99;min-width:0;margin:3px 0 0;padding:10px 12px;border:1px solid var(--line,#303b4b);border-radius:14px;background:var(--panel,#151a23);color:var(--text,#f4f7fb);font:12.5px/1.35 system-ui,sans-serif}' +
      '#cj-supabase-dev-account-detail .cj-account-live-dot{width:7px;height:7px;flex:0 0 7px!important;min-width:7px!important;border-radius:50%;background:var(--green,#49e6a6);box-shadow:0 0 0 3px var(--green-bg,#103a2a);opacity:1!important}' +
      '#cj-supabase-dev-account-detail .cj-account-identity{flex:1 1 auto!important;min-width:0;display:block;overflow:hidden;opacity:1!important}' +
      '#cj-supabase-dev-account-detail .cj-account-identity b{display:block;font-size:11px}' +
      '#cj-supabase-dev-account-detail .cj-account-identity small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted,#a9b4c2);font-size:11px}' +
      '#cj-supabase-dev-account-detail .cj-account-signout{margin-left:auto;flex:0 0 auto;min-height:40px;padding:9px 14px;border:1px solid var(--red,#ff637c);border-radius:999px;background:var(--red-bg,#461622);color:var(--red,#ff637c);font:600 12px system-ui,sans-serif;cursor:pointer}' +
      '@media(max-width:650px){#cj-supabase-dev-badge .cj-account-label{display:none}#cj-supabase-dev-account-detail{flex-basis:100%;padding:7px 8px}}';
    document.head.appendChild(style);

    var budget = document.getElementById('budget');
    var observer = budget && typeof MutationObserver !== 'undefined' ? new MutationObserver(mount) : null;
    var accountOpen = false;

    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
      });
    }
    function mount() {
      var bar = document.querySelector('#budget .budget-bar');
      if (!bar) return;
      bar.style.flexWrap = 'wrap';
      if (!bar.contains(badge)) bar.appendChild(badge);
      if (accountOpen) {
        detail.hidden = false;
        if (!bar.contains(detail)) bar.appendChild(detail);
      } else if (detail.parentNode) {
        detail.remove();
      }
    }
    function closeAccount() {
      accountOpen = false;
      badge.setAttribute('aria-expanded', 'false');
      detail.hidden = true;
      if (detail.parentNode) detail.remove();
    }
    badge.addEventListener('click', function () {
      accountOpen = !accountOpen;
      badge.setAttribute('aria-expanded', accountOpen ? 'true' : 'false');
      mount();
    });
    detail.querySelector('.cj-account-signout').addEventListener('click', function () {
      if (window.confirm('Sign out of the Supabase development account?')) signOut();
    });
    if (observer) observer.observe(budget, { childList: true });
    mount();
  }

  if (session && session.access_token && session.user) {
    prepareUserLocalData(session.user.id);
    showSignedInBadge();
  } else {
    authUi();
  }
})();
