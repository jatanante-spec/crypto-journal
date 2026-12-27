/**
 * Crypto Journal development market-data Edge Function.
 *
 * Ported from the complete Apps Script source in /home/user/uploads/Code.js.
 * The provider order and validation semantics are intentionally retained:
 * CoinGecko market data -> Yahoo market fallback; Yahoo genuine hourly OHLC
 * -> Kraken validated OHLC -> CoinGecko price-only hourly observations.
 * Price-only hourly data never supplies an invented hourly ATR.
 * Hourly volume is overlaid from Coinbase for the same hours when available (CLIMATE-PLUS-1).
 *
 * This file is development-only. User operations do not read or write journal
 * state. The v7 cronRefreshV1 operation (service-role bearer only) reads coin
 * lists and writes public.market_snapshots; it never writes legacy_state.
 * Supabase Auth/JWT verification remains enabled at deployment time.
 */

const edgeCache = (() => {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(String(key));
      if (!hit || hit.expiresAt <= Date.now()) {
        store.delete(String(key));
        return null;
      }
      return hit.value;
    },
    put(key, value, seconds) {
      store.set(String(key), { value: String(value), expiresAt: Date.now() + Number(seconds || 0) * 1000 });
    },
  };
})();

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function searchCoins(query) {
  const q = String(query || "").trim();
  if (q.length < 1) return [];
  const url =
    "https://api.coingecko.com/api/v3/search?query=" + encodeURIComponent(q);
  const data = await fetchJson_(url);
  const coins = (data && data.coins) || [];
  const out = [];
  const seen = {};
  for (let i = 0; i < coins.length && out.length < 24; i++) {
    const c = coins[i];
    if (!c) continue;
    const ticker = String(c.symbol || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 12);
    const id = String(c.id || "")
      .toLowerCase()
      .trim();
    if (!/^[A-Z0-9]{2,12}$/.test(ticker)) continue;
    if (!/^[a-z0-9-]{2,60}$/.test(id)) continue;
    if (seen[ticker]) continue;
    seen[ticker] = 1;
    out.push({
      ticker: ticker,
      id: id,
      name: String(c.name || ticker),
      sample: 1,
      vs: "gbp",
      core: false,
      marketCapRank: c.market_cap_rank == null ? null : Number(c.market_cap_rank),
    });
  }
  return out;
}

/**
 * Light Scout peek: market + closes + hourly (no ATR). Writes into a book
 * without switching the active seat. Prefer this over full fetchLive for glance.
 */
async function peekLive(coinId, vs, ticker) {
  // FAST-PRICES-1 (v6): market/closes/hourly run in parallel; market failure
  // still fails the peek, closes/hourly failures degrade to empty as before.
  const settled = await Promise.allSettled([
    fetchMarket(coinId, vs, ticker),
    fetchDailyCloses(coinId, vs, ticker),
    fetchHourlyPack(coinId, vs, ticker, true),
  ]);
  if (settled[0].status === "rejected") throw settled[0].reason;
  const market = settled[0].value;
  market.hourTrendSupport = null;
  market.hourlyFeed = null;
  market.hourlyOhlc = [];
  market.swing4h = null;   // SWING4H-1
  let closes = [];
  let hourly = [];
  let hourlyVolumes = [];
  let hourlyAts = [];
  let atrHourly = 0;
  let dailyMeta = null;
  if (settled[1].status === "fulfilled") { closes = settled[1].value.closes || []; dailyMeta = settled[1].value; }
  else console.warn("peek closes failed: " + settled[1].reason);
  if (settled[2].status === "fulfilled") {
    const hourPack = settled[2].value;
    hourly = hourPack.closes || [];
    hourlyVolumes = hourPack.volumes || [];
    hourlyAts = hourPack.ats || [];
    atrHourly = hourPack.atrHourly || 0;
    market.hourTrendSupport = hourPack.trendSupport || null;
    market.hourlyFeed = hourPack.feed || null;
    market.hourlyOhlc = (hourPack.ohlc || []).slice(-168);
    market.swing4h = hourPack.swing4h || null;   // SWING4H-1
  } else console.warn("peek hourly failed: " + settled[2].reason);
  return {
    market: market,
    closes: closes,
    dailyMeta: dailyMeta,
    hourly: hourly,
    hourlyVolumes: hourlyVolumes,
    hourlyAts: hourlyAts,
    atrHourly: atrHourly,
    atrDataVersion: 2,
    source: (market && market.source) || "Peek",
    peek: true,
  };
}

async function fetchLive(coinId, vs, ticker) {
  // CLIMATE-PLUS-1 · started first so it runs alongside the existing calls; it never rejects.
  const climateCtxJob = cpClimateCtx_(coinId, vs, ticker);
  const market = await fetchMarket(coinId, vs, ticker);
  market.hourTrendSupport = null;
  market.hourlyFeed = null;
  market.hourlyOhlc = [];
  market.swing4h = null;   // SWING4H-1
  let closes = [];
  let hourly = [];
  let hourlyVolumes = [];
  let hourlyAts = [];
  let atr14 = 0;
  let atrHourly = 0;
  let dailyMeta = null;
  try {
    const pack = await fetchDailyCloses(coinId, vs, ticker);
    closes = pack.closes || []; dailyMeta = pack;
  } catch (err) {
    console.warn("closes failed after market ok: " + err);
  }
  try {
    atr14 = await fetchAtr(coinId, vs, ticker);
  } catch (err) {
    console.warn("ATR failed: " + err);
  }
  try {
    const hourPack = await fetchHourlyPack(coinId, vs, ticker);
    hourly = hourPack.closes || [];
    hourlyVolumes = hourPack.volumes || [];
    hourlyAts = hourPack.ats || [];
    atrHourly = hourPack.atrHourly || 0;
    market.hourTrendSupport = hourPack.trendSupport || null;
    market.hourlyFeed = hourPack.feed || null;
    market.hourlyOhlc = (hourPack.ohlc || []).slice(-168);
    market.swing4h = hourPack.swing4h || null;   // SWING4H-1
  } catch (err) {
    console.warn("hourly failed: " + err);
  }
  market.climateCtx = await climateCtxJob;
  return {
    market: market,
    closes: closes,
    dailyMeta: dailyMeta,
    hourly: hourly,
    hourlyVolumes: hourlyVolumes,
    hourlyAts: hourlyAts,
    atr14: atr14,
    atrHourly: atrHourly,
    atrDataVersion: 2,
    source: market.source || "CoinGecko",
  };
}

async function fetchHourlyCloses(coinId, vs, ticker) {
  return (await fetchHourlyPack(coinId, vs, ticker)).closes;
}

// BP1: genuine candles first; price-only fallback explicitly remains unsuitable for ATR.
function bpFeedReason_(err) {
  const s=String(err&&err.message||err||'');
  if(/429|rate limit|Too many requests/i.test(s))return 'Provider rate limit; try later.';
  if(/401|403|Forbidden|Unauthorized/i.test(s))return 'Provider refused access.';
  if(/currency|symbol|identity|pair|mapping/i.test(s))return 'Coin/currency pair unsupported or identity validation failed.';
  if(/stale|consecutive|completed|future|candle|ATR|OHLC|invalid/i.test(s))return 'Candle data incomplete, stale, invalid or insufficient for ATR.';
  if(/timeout|timed out/i.test(s))return 'Provider request timed out.';
  return 'Provider request failed or returned no usable data.';
}
async function fetchHourlyPack(coinId, vs, ticker, skipVolumeOverlay) {
  const id=String(coinId||'solana'),cur=String(vs||'gbp').toLowerCase(),symbol=String(ticker||'SOL').toUpperCase(),attempts=[];
  function attach(p,source,status,note){
    p.swing4h=p.swing4h&&p.swing4h.length?{version:1,coinId:id,ticker:symbol,currency:cur,source:source,barAt:p.swing4h[p.swing4h.length-1][0],count:p.swing4h.length,bars:p.swing4h}:null;   // SWING4H-1
    p.feed={fx:p.fx||null,volumeSource:p.volumeSource||null,version:1,coinId:id,ticker:symbol,currency:cur,source:source,status:status,barAt:p.ats&&p.ats.length?p.ats[p.ats.length-1]:null,count:(p.closes||[]).length,retrievedAt:new Date().toISOString(),attempts:attempts.slice(),note:note};return p;
  }
  try {
    /* CLIMATE-FILLS-1 (v19): no hard-coded allowlist gate before Yahoo —
       Yahoo validates its own symbol in the response meta, Kraken keeps
       its verified ID/ticker map inside fetchHourlyFromKraken_, and the
       CoinGecko fallback is by exact coin id. Coins outside the old list
       (e.g. OCEAN) can now get genuine hourly candles + volume. */
    const p=await fetchHourlyFromYahoo_(symbol,cur);
    if(!(p.atrHourly>0&&isFinite(p.atrHourly)))throw new Error('Hourly ATR invalid');
    if(skipVolumeOverlay){p.volumeSource={source:'Yahoo (own volume)',status:'FALLBACK',reason:'Coinbase overlay skipped on Scout peek'};}else await cpOverlayVolume_(p,symbol,cur,'Yahoo');
    attempts.push({source:'Yahoo',status:'READY'});
    return attach(p,'Yahoo hourly OHLC (GBP may use USD conversion)','READY','Candles and ATR come from the same hourly series. Quote/range can use a different provider. Yahoo GBP fallback may scale USD candles using its cached GBPUSD rate, not historical hourly FX.');
  }catch(e){attempts.push({source:'Yahoo',status:'FAILED',reason:bpFeedReason_(e)});}
  try {
    const p=await fetchHourlyFromKraken_(id,cur,symbol);
    if(skipVolumeOverlay){p.volumeSource={source:'Kraken (own volume)',status:'FALLBACK',reason:'Coinbase overlay skipped on Scout peek'};}else await cpOverlayVolume_(p,symbol,cur,'Kraken');
    attempts.push({source:'Kraken',status:'READY'});
    return attach(p,'Kraken '+p.pair+' hourly OHLC','READY',p.fx?'USD exchange candles converted to GBP using one completed GBP/USD candle close at '+p.fx.at+'. This is not historical hourly FX adjustment or a native GBP market. Quote/range providers may differ.':'Native quote-currency exchange candles; no FX conversion. Candle and quote/range providers may differ.');
  }catch(e){attempts.push({source:'Kraken',status:'FAILED',reason:bpFeedReason_(e)});}
  try {
    /* FETCH-FALLBACK-1 (v25): genuine exchange candles (Coinbase, then
       Binance, then Kraken) before CoinGecko price-only. MASK had no
       Yahoo chart and CoinGecko was rate-limited, so hourly evidence
       died even though exchanges list it. Source labelled, never blended. */
    const got=await exchangeHourlyPack_(symbol,cur,attempts);
    attempts.push({source:got.provider,status:'READY'});
    return attach(got.pack,got.source,'READY',got.note);
  }catch(e){attempts.push({source:'Exchanges',status:'FAILED',reason:bpFeedReason_(e)});}
  try {
    const p=await fetchHourlyFromCoinGecko_(id,cur);
    if(skipVolumeOverlay){p.volumeSource={source:'CoinGecko (own volume)',status:'FALLBACK',reason:'Coinbase overlay skipped on Scout peek'};}else await cpOverlayVolume_(p,symbol,cur,'CoinGecko');
    attempts.push({source:'CoinGecko',status:'PRICE_ONLY'});
    return attach(p,'CoinGecko hourly price observations','PRICE_ONLY','Chart prices refreshed, but genuine hourly candles were unavailable. No hourly ATR or stop/target proposal is invented.');
  }catch(e){attempts.push({source:'CoinGecko',status:'FAILED',reason:bpFeedReason_(e)});}
  return attach({closes:[],volumes:[],ats:[],atrHourly:0,trendSupport:null},'No usable hourly feed','UNAVAILABLE','Quote may have refreshed; hourly evidence did not. Inspect the attempts above.');
}
function bpKrakenAsset_(coinId,ticker){
  // Explicit canonical CoinGecko ID + ticker mapping: never guess from a shared ticker alone.
  const map={bitcoin:['BTC','XBT'],ethereum:['ETH','ETH'],solana:['SOL','SOL'],cardano:['ADA','ADA'],uniswap:['UNI','UNI'],ripple:['XRP','XRP'],dogecoin:['DOGE','XDG'],polkadot:['DOT','DOT'],chainlink:['LINK','LINK'],litecoin:['LTC','LTC'],'avalanche-2':['AVAX','AVAX'],cosmos:['ATOM','ATOM'],stellar:['XLM','XLM'],aave:['AAVE','AAVE'],aptos:['APT','APT'],'near':['NEAR','NEAR'],'bitcoin-cash':['BCH','BCH'],'ethereum-classic':['ETC','ETC'],algorand:['ALGO','ALGO'],filecoin:['FIL','FIL'],decentraland:['MANA','MANA'],'the-sandbox':['SAND','SAND'],optimism:['OP','OP'],arbitrum:['ARB','ARB'],sui:['SUI','SUI'],'matic-network':['MATIC','MATIC'],'injective-protocol':['INJ','INJ'],'fetch-ai':['FET','FET'],'render-token':['RENDER','RENDER'],'the-open-network':['TON','TON'],'sei-network':['SEI','SEI'],'immutable-x':['IMX','IMX'],'the-graph':['GRT','GRT'],'hedera-hashgraph':['HBAR','HBAR'],vechain:['VET','VET'],pepe:['PEPE','PEPE'],'shiba-inu':['SHIB','SHIB'],dogwifcoin:['WIF','WIF'],bonk:['BONK','BONK']};
  const pair=map[coinId];if(!pair||pair[0]!==ticker)throw new Error('No verified Kraken coin identity mapping');return pair[1];
}
async function fetchHourlyFromKraken_(coinId,currency,ticker){
  if(!/^(gbp|usd|eur)$/.test(currency))throw new Error('Unsupported Kraken currency');
  const asset=bpKrakenAsset_(coinId,ticker),quote=currency.toUpperCase();
  try{return await bpKrakenNative_(asset,quote);}catch(e){
    if(currency!=='gbp'||isRateLimitErr_(e))throw e;
    const usd=await bpKrakenNative_(asset,'USD');
    const cache=edgeCache;let fx=null;
    try{fx=JSON.parse(cache.get('bp1_kraken_gbpusd_fx')||'null');}catch(ignore){}
    if(!fx||!(fx.rate>0)||!isFinite(fx.rate)||!isFinite(Date.parse(fx.at))||Date.now()-Date.parse(fx.at)>3*3600000||Date.parse(fx.at)>Date.now()){
      const fp=await bpKrakenNative_('GBP','USD');fx={rate:fp.closes[fp.closes.length-1],at:fp.ats[fp.ats.length-1],source:'Kraken GBP/USD completed hourly close'};
      try{cache.put('bp1_kraken_gbpusd_fx',JSON.stringify(fx),600);}catch(ignore){}
    }
    if(!(fx.rate>0&&isFinite(fx.rate))||!isFinite(Date.parse(fx.at))||Date.now()-Date.parse(fx.at)>3*3600000)throw new Error('Stale or invalid FX candle');
    usd.closes=usd.closes.map(function(v){return v/fx.rate;});usd.atrHourly/=fx.rate;usd.ohlc=(usd.ohlc||[]).map(function(r){return [r[0],r[1]/fx.rate,r[2]/fx.rate,r[3]/fx.rate,r[4]/fx.rate];});usd.swing4h=(usd.swing4h||[]).map(function(r){return [r[0],Number((r[1]/fx.rate).toPrecision(6)),Number((r[2]/fx.rate).toPrecision(6)),Number((r[3]/fx.rate).toPrecision(6)),Number((r[4]/fx.rate).toPrecision(6))];});usd.fx=fx;usd.pair=asset+'/USD converted to GBP';return usd;
  }
}
async function bpKrakenNative_(asset,quote){
  const wanted=asset+'/'+quote,query=asset+quote;
  const cache=edgeCache,cacheKey='bp1_pair_'+query;
  let pair=null,cached=cache.get(cacheKey);
  if(cached){try{pair=JSON.parse(cached);}catch(e){}}
  if(!pair){
    const data=await fetchJson_('https://api.kraken.com/0/public/AssetPairs?pair='+encodeURIComponent(query));
    if(data.error&&data.error.length)throw new Error(/rate limit/i.test(data.error.join(' '))?'Kraken rate limit':'Kraken pair unavailable');
    const results=data.result||{},keys=Object.keys(results).filter(function(k){const p=results[k];return p.wsname===wanted&&p.status==='online';});
    if(keys.length!==1)throw new Error('Kraken pair identity mismatch');
    const found=results[keys[0]];pair={key:keys[0],altname:found.altname,wsname:found.wsname};
    try{cache.put(cacheKey,JSON.stringify(pair),3600);}catch(e){}
  }
  if(pair.wsname!==wanted||!pair.key||!pair.altname)throw new Error('Cached pair identity mismatch');
  const data=await fetchJson_('https://api.kraken.com/0/public/OHLC?pair='+encodeURIComponent(pair.altname)+'&interval=60');
  if(data.error&&data.error.length)throw new Error(/rate limit/i.test(data.error.join(' '))?'Kraken rate limit':'Kraken OHLC unavailable');
  const result=data.result||{},keys=Object.keys(result).filter(function(k){return k!=='last';});
  if(keys.length!==1||keys[0]!==pair.key)throw new Error('Kraken OHLC pair identity mismatch');
  const p=bpKrakenPack_(result[keys[0]]);p.pair=wanted;return p;
}
function bpKrakenPack_(rows){
  if(!Array.isArray(rows)||rows.length<16)throw new Error('Insufficient hourly candles');
  const cutoff=Math.floor(Date.now()/3600000)*3600000,pack={closes:[],volumes:[],ats:[],bars:[]};
  // Kraken's final row is an uncommitted candle: always exclude it as well as the current hour.
  rows.slice(0,-1).forEach(function(r){
    if(!Array.isArray(r)||r.length<8)throw new Error('Invalid candle row');
    const ts=Number(r[0])*1000,o=Number(r[1]),h=Number(r[2]),l=Number(r[3]),c=Number(r[4]),vol=Number(r[6]);
    if(!isFinite(ts)||ts%3600000!==0)throw new Error('Invalid candle time');
    if(ts>cutoff)throw new Error('Future candle');if(ts===cutoff)return;
    if([r[1],r[2],r[3],r[4]].some(function(v){return v==null||v==='';})||![o,h,l,c].every(function(v){return v>0&&isFinite(v);})||h<l||o>h||o<l||c>h||c<l)throw new Error('Invalid OHLC candle');
    if(pack.ats.length&&ts<=Date.parse(pack.ats[pack.ats.length-1]))throw new Error('Invalid candle ordering');
    pack.closes.push(c);pack.volumes.push(r[6]!=null&&r[6]!==''&&vol>=0&&isFinite(vol)?vol:null);pack.ats.push(new Date(ts).toISOString());pack.bars.push({o:o,h:h,l:l,c:c});
  });
  const swing4h=swing4hBars_(pack.ats,pack.bars);   // SWING4H-1
  const tail=validatedHourlyTail_(pack),atr=atrFromBars_(tail.bars);
  if(!(atr>0&&isFinite(atr)))throw new Error('Invalid hourly ATR');
  const support=hourlyAdx_(tail.bars,tail.ats[tail.ats.length-1]);if(support)support.source='Kraken 60m OHLC';
  return {closes:tail.closes,volumes:tail.volumes,ats:tail.ats,ohlc:tail.bars.map(function(b,i){return [tail.ats[tail.ats.length-tail.bars.length+i],b.o,b.h,b.l,b.c];}),atrHourly:atr,trendSupport:support,swing4h:swing4h};
}

/* SWING4H-1 · completed UTC 4-hour bars for the Sizer swing plan, built from the FULL hourly series
   before the hourly trim. A bucket needs at
   least 3 of its 4 hours; only buckets that ended before the current hour are kept; last 84 = 14 days.
   Values are rounded to 6 significant figures to keep the synced book small. */
function swing4hBars_(ats, bars) {
  const cutoff = Math.floor(Date.now() / 3600000) * 3600000, by = {};
  const r6 = function(v) { return Number(Number(v).toPrecision(6)); };
  for (let i = 0; i < (ats || []).length; i++) {
    const ts = Date.parse(ats[i]), b = bars && bars[i];
    if (!isFinite(ts) || !b || ![b.h, b.l, b.c].every(function(v) { return v != null && isFinite(Number(v)) && Number(v) > 0; })) continue;
    const k = Math.floor(ts / 14400000) * 14400000, o = b.o != null && Number(b.o) > 0 ? Number(b.o) : Number(b.c);
    const g = by[k];
    if (!g) by[k] = { o: o, h: Number(b.h), l: Number(b.l), c: Number(b.c), n: 1, last: ts };
    else { if (ts > g.last) { g.c = Number(b.c); g.last = ts; } g.h = Math.max(g.h, Number(b.h)); g.l = Math.min(g.l, Number(b.l)); g.n++; }
  }
  return Object.keys(by).map(Number).sort(function(a, b) { return a - b; })
    .filter(function(k) { return k + 14400000 <= cutoff && by[k].n >= 3; })
    .slice(-84).map(function(k) { const g = by[k]; return [new Date(k).toISOString(), r6(g.o), r6(g.h), r6(g.l), r6(g.c)]; });
}

/** Keep a recent contiguous tail; never manufacture missing hours. */
function validatedHourlyTail_(pack) {
  const ats = pack.ats || [];
  let start = 0;
  for (let i = 1; i < ats.length; i++) {
    if (Date.parse(ats[i]) - Date.parse(ats[i - 1]) !== 3600000) start = i;
  }
  if (ats.length - start < 15) throw new Error("Need 15 consecutive completed hourly observations.");
  const last = Date.parse(ats[ats.length - 1]);
  if (!isFinite(last) || Date.now() - last > 3 * 3600000) throw new Error("Hourly data is stale.");
  start = Math.max(start, ats.length - HOURLY_KEEP_);
  // REAL-MACD-1 (v9.10): closes+timestamps keep 216h (9d) so 50 completed 4h
  // bars are reachable (168h capped at 41); volumes/OHLC bars stay 168h,
  // aligned to the tail of the closes.
  const barStart = Math.max(start, ats.length - HOURLY_OHLC_KEEP_);
  return { closes: pack.closes.slice(start), volumes: pack.volumes.slice(barStart), ats: ats.slice(start), bars: pack.bars ? pack.bars.slice(barStart) : [] };
}

/** Bucket CG price/volume rows into true 1h bars (ts in ms). */
function bucketHourlySeries_(prices, volumes) {
  const byHour = {};
  const cutoff = Math.floor(Date.now() / 3600000) * 3600000;
  (prices || []).slice().sort(function(a,b) { return a[0]-b[0]; }).forEach(function(row) {
    const ts = Number(row[0]), px = Number(row[1]);
    if (!isFinite(ts) || !(px > 0) || !isFinite(px)) return;
    const hour = Math.floor(ts / 3600000) * 3600000;
    if (hour >= cutoff) return;
    byHour[hour] = px;
  });
  const hours = Object.keys(byHour).map(Number).sort(function(a,b) { return a-b; });
  // market_chart total_volumes are rolling 24h snapshots, NOT bar volume.
  return { closes: hours.map(function(h) { return byHour[h]; }),
    volumes: hours.map(function() { return null; }),
    ats: hours.map(function(h) { return new Date(h).toISOString(); }) };
}

function atrFromCloseSeries_(closes) {
  const moves = [];
  for (let i = 1; i < closes.length; i++) {
    const a = Number(closes[i]);
    const b = Number(closes[i - 1]);
    if (!(a > 0) || !(b > 0)) continue;
    moves.push(Math.abs(a - b));
  }
  const window = moves.slice(-14);
  if (window.length < 7) return 0;
  const sum = window.reduce(function (x, y) {
    return x + y;
  }, 0);
  return sum / window.length;
}

/** REAL-MACD-1 (v9.10): keep 216h (9d) of hourly closes+timestamps so MA/MACD
 *  can reach 50 completed 4h bars; volumes/OHLC stay 168h (7d). */
var HOURLY_KEEP_ = 216;
var HOURLY_OHLC_KEEP_ = 168;

async function fetchHourlyFromCoinGecko_(id, currency) {
  const base = "https://api.coingecko.com/api/v3/coins/" + encodeURIComponent(id) +
    "/market_chart?vs_currency=" + encodeURIComponent(currency) + "&days=7";
  let data;
  try { data = await fetchJson_(base + "&interval=hourly"); }
  catch (err) { if (isRateLimitErr_(err)) throw err; data = await fetchJson_(base); }
  const pack = validatedHourlyTail_(bucketHourlySeries_(data.prices || [], []));
  // Hourly price observations can support RSI, but are not OHLC candles.
  return { closes: pack.closes, volumes: pack.volumes, ats: pack.ats, atrHourly: 0 };
}

async function fetchHourlyFromYahoo_(ticker, currency) {
  const chart = await yahooChart_(ticker, currency, "60m", "15d");   // 15 days fetched; closes trimmed to 216h, OHLC/volumes to 168h
  const raw = chart.indicators && chart.indicators.quote && chart.indicators.quote[0];
  if (!raw) throw new Error("Yahoo hourly had no quote.");
  const pack = { closes: [], volumes: [], ats: [], bars: [] };
  const cutoff = Math.floor(Date.now() / 3600000) * 3600000;
  (chart.timestamp || []).forEach(function(sec, i) {
    const ts = Number(sec) * 1000;
    const c = raw.close && raw.close[i], h = raw.high && raw.high[i], l = raw.low && raw.low[i];
    if (!(ts > 0) || ts % 3600000 !== 0 || ts >= cutoff) return;
    if (![c,h,l].every(function(v) { return v != null && isFinite(Number(v)) && Number(v) > 0; })) return;
    if (Number(h) < Number(l) || Number(c) > Number(h) || Number(c) < Number(l)) return;
    const v = raw.volume && raw.volume[i];
    pack.closes.push(Number(c));
    // Yahoo crypto often reports 0 for hours it has no volume for: missing data, never "quiet".
    pack.volumes.push(v != null && isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    pack.ats.push(new Date(ts).toISOString());
    pack.bars.push({o:raw.open&&raw.open[i]!=null?Number(raw.open[i]):null,h:Number(h), l:Number(l), c:Number(c)});
  });
  const swing4h = swing4hBars_(pack.ats, pack.bars);
  const tail = validatedHourlyTail_(pack);
  return {closes:tail.closes, volumes:tail.volumes, ats:tail.ats, ohlc:tail.bars.map(function(b,i){return [tail.ats[tail.ats.length-tail.bars.length+i],b.o,b.h,b.l,b.c];}),atrHourly:atrFromBars_(tail.bars),trendSupport:hourlyAdx_(tail.bars,tail.ats[tail.ats.length-1]),swing4h:swing4h};
}

async function fetchAtr(coinId, vs, ticker) {
  const id = String(coinId || "solana");
  const currency = String(vs || "gbp").toLowerCase();
  const symbol = String(ticker || "SOL").toUpperCase();
  const errors = [];
  try {
    return await fetchAtrFromCoinGecko_(id, currency);
  } catch (err) {
    errors.push(err.message);
  }
  try {
    return await fetchAtrFromYahoo_(symbol, currency);
  } catch (err) {
    errors.push(err.message);
  }
  try {
    return await exchangeDailyAtr_(symbol, currency);
  } catch (err) {
    errors.push(err.message);
  }
  throw new Error("ATR fetch failed. " + errors.join(" | "));
}

function atrFromBars_(bars) {
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const high = Number(bars[i].h);
    const low = Number(bars[i].l);
    const prev = Number(bars[i - 1].c);
    if (!isFinite(high) || !isFinite(low) || !isFinite(prev)) continue;
    trs.push(Math.max(high - low, Math.abs(high - prev), Math.abs(low - prev)));
  }
  if (trs.length < 14) throw new Error("Need 15 bars for ATR(14).");
  // TRUE-INDICATORS-1: Wilder ATR(14) — seed with mean of first 14 TRs, then smooth.
  let atr = trs.slice(0, 14).reduce(function (a, b) { return a + b; }, 0) / 14;
  for (let i = 14; i < trs.length; i++) atr = (atr * 13 + trs[i]) / 14;
  return atr;
}

async function fetchAtrFromCoinGecko_(id, currency) {
  const rows = await fetchJson_("https://api.coingecko.com/api/v3/coins/" + encodeURIComponent(id) +
    "/ohlc?vs_currency=" + encodeURIComponent(currency) + "&days=30");
  // This endpoint returns 4h candles, timestamped at CLOSE. Aggregate six
  // consecutive completed candles into each UTC day before calculating ATR.
  const days = {};
  (rows || []).slice().sort(function(a,b) { return a[0]-b[0]; }).forEach(function(r) {
    const ts = Number(r[0]);
    if (!(ts > 0) || ts > Date.now() || ts % 14400000 !== 0) return;
    if (![r[2],r[3],r[4]].every(function(v) { return v != null && isFinite(Number(v)) && Number(v)>0; })) return;
    const day = Math.floor((ts - 1) / 86400000) * 86400000;
    if (!days[day]) days[day] = {};
    days[day][ts] = {h:Number(r[2]),l:Number(r[3]),c:Number(r[4])};
  });
  let bars = [], previous = null;
  Object.keys(days).map(Number).sort(function(a,b) {return a-b;}).forEach(function(day) {
    const parts = days[day], stamps = Object.keys(parts).map(Number).sort(function(a,b) {return a-b;});
    if (stamps.length !== 6 || stamps.some(function(ts,i) {return ts !== day+(i+1)*14400000;})) return;
    if (previous != null && day-previous !== 86400000) bars=[];
    bars.push({h:Math.max.apply(null, stamps.map(function(t){return parts[t].h;})),
      l:Math.min.apply(null, stamps.map(function(t){return parts[t].l;})), c:parts[stamps[5]].c});
    previous=day;
  });
  if (previous == null || Date.now()-(previous+86400000)>2*86400000) throw new Error("Daily OHLC stale.");
  return atrFromBars_(bars);
}

async function fetchAtrFromYahoo_(ticker, currency) {
  const chart = await yahooChart_(ticker, currency);
  const raw = chart.indicators && chart.indicators.quote && chart.indicators.quote[0];
  if (!raw) throw new Error("Yahoo had no OHLC for ATR.");
  const bars = [];
  const n = (raw.close || []).length;
  for (let i = 0; i < n; i++) {
    if (!chart.timestamp || Number(chart.timestamp[i]) * 1000 >= Math.floor(Date.now()/86400000)*86400000) continue;
    if (raw.high[i] == null || raw.low[i] == null || raw.close[i] == null) continue;
    bars.push({ h: raw.high[i], l: raw.low[i], c: raw.close[i] });
  }
  return atrFromBars_(bars);
}

async function fetchMarket(coinId, vs, ticker) {
  const id = String(coinId || "solana");
  const currency = String(vs || "gbp").toLowerCase();
  const symbol = String(ticker || "SOL").toUpperCase();
  const errors = [];
  try {
    return await fetchMarketFromCoinGeckoMarkets_(id, currency);
  } catch (err) {
    errors.push(shortProviderReason_("CoinGecko", err));
    // On 429, skip the second CoinGecko call — same quota, burns the fallback.
    if (!isRateLimitErr_(err)) {
      try {
        return await fetchMarketFromCoinGeckoCoin_(id, currency);
      } catch (err2) {
        errors.push(shortProviderReason_("CoinGecko", err2));
      }
    }
  }
  try {
    return await fetchMarketFromYahoo_(symbol, currency);
  } catch (err) {
    errors.push(shortProviderReason_("Yahoo", err));
  }
  /* FETCH-FALLBACK-1 (v25): exchange markets after CoinGecko/Yahoo.
     MASK: CoinGecko 429 + no Yahoo MASK chart used to kill the whole
     Fetch. Coinbase, then Binance, then Kraken; first real market wins,
     source labelled (incl. USD/USDT->GBP conversion), never blended. */
  for (const pair of [["Coinbase", coinbaseMarket_], ["Binance", binanceMarket_], ["Kraken", krakenMarket_]]) {
    try {
      return await pair[1](symbol, currency);
    } catch (err) {
      errors.push(shortProviderReason_(pair[0], err));
    }
  }
  throw new Error("No live price for " + symbol + " \u2014 " + errors.join(" \u00b7 ") + ".");
}

async function fetchDailyCloses(coinId, vs, ticker) {
  const id = String(coinId || "solana");
  const currency = String(vs || "gbp").toLowerCase();
  const symbol = String(ticker || "SOL").toUpperCase();
  // TRUE-INDICATORS-1: genuine daily bars with timestamps + highs. Yahoo 1d
  // first (real daily highs for Reach); CoinGecko days=120 fallback (>90d
  // auto-granularity is daily; days=90 was hourly in disguise). Cached 12h.
  const cacheKey = "dailyPack2:" + id + ":" + currency;
  const hit = edgeCache.get(cacheKey);
  if (hit) { try { const v = JSON.parse(hit); if (v && Array.isArray(v.closes) && v.closes.length >= 14) return v; } catch (_) {} }
  const errors = [];
  try {
    const pack = await fetchDailyPackFromYahoo_(symbol, currency);
    try { edgeCache.put(cacheKey, JSON.stringify(pack), 12 * 3600); } catch (_) {}
    return pack;
  } catch (err) { errors.push(err.message); }
  try {
    const pack = await fetchClosesFromCoinGecko_(id, currency);
    try { edgeCache.put(cacheKey, JSON.stringify(pack), 12 * 3600); } catch (_) {}
    return pack;
  } catch (err) { errors.push(err.message); }
  try {
    const pack = await exchangeDailyPack_(symbol, currency);
    try { edgeCache.put(cacheKey, JSON.stringify(pack), 12 * 3600); } catch (_) {}
    return pack;
  } catch (err) { errors.push(err.message); }
  throw new Error("Closes fetch failed. " + errors.join(" | "));
}
function validateDailyPack_(pack) {
  const ats = pack.ats || [];
  if (!pack.closes || pack.closes.length < 14 || ats.length !== pack.closes.length) throw new Error("Daily pack too short.");
  for (let i = 1; i < ats.length; i++) {
    const gap = ats[i] - ats[i - 1];
    if (!(gap >= 20 * 3600000 && gap <= 28 * 3600000)) throw new Error("Daily spacing invalid (" + Math.round(gap / 3600000) + "h).");
  }
  if (Date.now() - ats[ats.length - 1] > 72 * 3600000) throw new Error("Daily closes stale.");
  return pack;
}
async function fetchDailyPackFromYahoo_(ticker, currency) {
  const pack = await yahooChartPack_(ticker, currency, "1d", "6mo");
  const chart = pack.chart;
  const raw = chart.indicators && chart.indicators.quote && chart.indicators.quote[0];
  const closes = [], ats = [], highs = [];
  const n = (chart.timestamp || []).length;
  for (let i = 0; i < n; i++) {
    const c = raw && raw.close ? Number(raw.close[i]) : NaN;
    const h = raw && raw.high ? Number(raw.high[i]) : NaN;
    const ts = Number(chart.timestamp[i]) * 1000;
    if (!(c > 0) || !(h > 0) || !(ts > 0)) continue;
    // Drop the still-forming current UTC day: only completed days count.
    if (ts >= Math.floor(Date.now() / 86400000) * 86400000) continue;
    closes.push(c); ats.push(ts); highs.push(Math.max(h, c));
  }
  return validateDailyPack_({ closes: closes.slice(-60), ats: ats.slice(-60), highs: highs.slice(-60), source: pack.viaUsd ? "Yahoo daily · USD→GBP" : "Yahoo daily" });
}

async function fetchMarketFromCoinGeckoMarkets_(id, currency) {
  const url =
    "https://api.coingecko.com/api/v3/coins/markets?vs_currency=" +
    encodeURIComponent(currency) +
    "&ids=" +
    encodeURIComponent(id) +
    "&price_change_percentage=24h,7d,14d,30d";
  const rows = await fetchJson_(url);
  const row = rows && rows[0];
  if (!row || row.current_price == null) {
    throw new Error("CoinGecko markets had no " + id + "/" + currency + " row.");
  }
  return {
    price: Number(row.current_price),
    high24h: Number(row.high_24h) > 0 ? Number(row.high_24h) : null,
    low24h: Number(row.low_24h) > 0 ? Number(row.low_24h) : null,
    change24h: n_(row.price_change_percentage_24h_in_currency, 4),
    change7d: n_(row.price_change_percentage_7d_in_currency, 4),
    change14d: n_(row.price_change_percentage_14d_in_currency, 4),
    change30d: n_(row.price_change_percentage_30d_in_currency, 4),
    source: "CoinGecko",
    rangeBasis: "rolling24h",
  };
}

async function fetchMarketFromCoinGeckoCoin_(id, currency) {
  const url =
    "https://api.coingecko.com/api/v3/coins/" +
    encodeURIComponent(id) +
    "?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false";
  const data = await fetchJson_(url);
  const md = data.market_data;
  if (!md) throw new Error("CoinGecko coin had no market_data.");
  const price = md.current_price && md.current_price[currency];
  const high24h = md.high_24h && md.high_24h[currency];
  const low24h = md.low_24h && md.low_24h[currency];
  if (price == null || high24h == null || low24h == null) {
    throw new Error("No " + currency.toUpperCase() + " prices for " + id + ".");
  }
  return {
    price: Number(price),
    high24h: Number(high24h) > 0 ? Number(high24h) : null,
    low24h: Number(low24h) > 0 ? Number(low24h) : null,
    change24h: n_(md.price_change_percentage_24h_in_currency && md.price_change_percentage_24h_in_currency[currency], 4),
    change7d: n_(md.price_change_percentage_7d_in_currency && md.price_change_percentage_7d_in_currency[currency], 4),
    change14d: n_(md.price_change_percentage_14d_in_currency && md.price_change_percentage_14d_in_currency[currency], 4),
    change30d: n_(md.price_change_percentage_30d_in_currency && md.price_change_percentage_30d_in_currency[currency], 4),
    source: "CoinGecko",
    rangeBasis: "rolling24h",
  };
}

async function fetchClosesFromCoinGecko_(id, currency) {
  const url =
    "https://api.coingecko.com/api/v3/coins/" +
    encodeURIComponent(id) +
    "/market_chart?vs_currency=" +
    encodeURIComponent(currency) +
    "&days=120";
  const data = await fetchJson_(url);
  const prices = data.prices || [];
  if (!prices.length) throw new Error("CoinGecko market_chart returned no prices.");
  const rows = prices.filter(function (r) { return Number(r[0]) > 0 && Number(r[1]) > 0; }).slice(-60);
  // No daily highs from market_chart: highs null, Reach treats as missing.
  return validateDailyPack_({ closes: rows.map(function (r) { return Number(r[1]); }), ats: rows.map(function (r) { return Number(r[0]); }), highs: null, source: "CoinGecko daily" });
}

async function fetchMarketFromYahoo_(ticker, currency) {
  /* MARKET-TRUE-1: same rolling definition as CoinGecko. Hourly bars over
     1mo: price = latest close, 24h high/low = max/min of hourly highs/lows
     in the last 24h, changes vs the close 24h/7d/14d/30d earlier. Missing
     reference bar = null (unavailable), never 0 or a shorter window. */
  const pack = await yahooChartPack_(ticker, currency, "1h", "1mo");
  const chart = pack.chart;
  const raw = chart.indicators && chart.indicators.quote && chart.indicators.quote[0];
  const rows = [];
  const n = (chart.timestamp || []).length;
  for (let i = 0; i < n; i++) {
    const ts = Number(chart.timestamp[i]) * 1000;
    const c = raw && raw.close ? Number(raw.close[i]) : NaN;
    const h = raw && raw.high ? Number(raw.high[i]) : NaN;
    const l = raw && raw.low ? Number(raw.low[i]) : NaN;
    if (ts > 0 && c > 0) rows.push({ ts: ts, c: c, h: h > 0 ? h : c, l: l > 0 ? l : c });
  }
  if (rows.length < 25) throw new Error("Yahoo returned too few hourly bars for " + ticker + ".");
  const last = rows[rows.length - 1];
  const day = rows.filter(function (r) { return r.ts > last.ts - 86400000 && r.ts <= last.ts; });
  if (day.length < 20) throw new Error("Yahoo hourly 24h window incomplete for " + ticker + ".");
  const refAt = function (msAgo) {
    const target = last.ts - msAgo;
    let best = null;
    for (const r of rows) if (Math.abs(r.ts - target) <= 5400000 && (!best || Math.abs(r.ts - target) < Math.abs(best.ts - target))) best = r;
    return best ? best.c : null;
  };
  const src = pack.viaUsd ? "Yahoo · USD→GBP" : "Yahoo";
  return {
    price: last.c,
    high24h: Math.max.apply(null, day.map(function (r) { return r.h; })),
    low24h: Math.min.apply(null, day.map(function (r) { return r.l; })),
    change24h: n_(pctChange_(last.c, refAt(86400000)), 4),
    change7d: n_(pctChange_(last.c, refAt(7 * 86400000)), 4),
    change14d: n_(pctChange_(last.c, refAt(14 * 86400000)), 4),
    change30d: n_(pctChange_(last.c, refAt(30 * 86400000)), 4),
    source: src,
    rangeBasis: "rolling24h",
  };
}


/* FETCH-FALLBACK-1 (v25) START · exchange fallbacks when CoinGecko is
   rate-limited and Yahoo has no chart (MASK, 27 Dec 2026). Coinbase,
   then Binance, then Kraken. Each provider validates its own market
   (product/pair/symbol existence + echo where the API gives one), the
   source is labelled including any USD/USDT->GBP conversion at one
   current FX rate (not historical FX), and providers are never blended.
   Ticker-only identity caveat matches the v19 Climate Coinbase check. */
function shortProviderReason_(provider, err) {
  const m = String((err && err.message) || err || "");
  if (/429|rate limit/i.test(m)) return provider + " rate-limited";
  if (/404|not found|no chart|no market|unavailable for|pair unavailable|identity mismatch|no Coinbase|no usable/i.test(m)) return provider + " no market";
  if (/timeout|timed out|abort/i.test(m)) return provider + " timed out";
  return provider + " unavailable";
}
async function fxUsdPerGbp_() {
  const hit = edgeCache.get("fx_usd_per_gbp");
  if (hit && Number(hit) > 0) return Number(hit);
  try {
    const t = await cpJson_("https://api.exchange.coinbase.com/products/GBP-USD/ticker", 5000);
    const rate = Number(t && t.price);
    if (rate > 0 && isFinite(rate)) { try { edgeCache.put("fx_usd_per_gbp", String(rate), 3600); } catch (_) {} return rate; }
  } catch (_) { /* Yahoo FX below */ }
  return yahooUsdPerGbp_();
}
async function convertBars_(bars, fromCur, cur) {
  const from = String(fromCur || "").toUpperCase(), to = String(cur || "gbp").toUpperCase();
  if (from === to) return { bars: bars, note: "" };
  let mult = null, note = "";
  if ((from === "USD" || from === "USDT") && to === "GBP") { mult = 1 / (await fxUsdPerGbp_()); note = " · " + from + "→GBP"; }
  else if (from === "GBP" && to === "USD") { mult = await fxUsdPerGbp_(); note = " · GBP→USD"; }
  if (!(mult > 0) || !isFinite(mult)) throw new Error("No " + from + "→" + to + " conversion");
  return { bars: bars.map(function (b) { return { t: b.t, o: b.o * mult, h: b.h * mult, l: b.l * mult, c: b.c * mult, v: b.v }; }), note: note, mult: mult };
}
function cleanBars_(rows, granMs) {
  const cutoff = Math.floor(Date.now() / granMs) * granMs, byT = {};
  (rows || []).forEach(function (b) {
    if (!b || !(b.t > 0) || b.t % granMs !== 0 || b.t >= cutoff) return; // completed bars only
    if (![b.o, b.h, b.l, b.c].every(function (x) { return x > 0 && isFinite(x); }) || b.h < b.l || b.c > b.h || b.c < b.l) return;
    byT[b.t] = { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v > 0 && isFinite(b.v) ? b.v : null };
  });
  return Object.keys(byT).map(Number).sort(function (a, b) { return a - b; }).map(function (t) { return byT[t]; });
}
async function coinbaseBars_(ticker, cur, gran, count) {
  const got = await cpCoinbaseProduct_(ticker, cur, gran, count);
  const productCur = got.product.split("-")[1] || "";
  const conv = await convertBars_(cleanBars_(got.bars, gran * 1000), productCur, cur);
  if (conv.bars.length < 15) throw new Error("Coinbase returned too few candles");
  return { bars: conv.bars, product: got.product, source: "Coinbase " + got.product + conv.note, mult: conv.mult || 1 };
}
async function binanceBars_(ticker, cur, interval, limit) {
  const sym = ticker + "USDT", granMs = interval === "1d" ? 86400000 : 3600000;
  let rows = null, lastErr = null;
  for (const host of ["https://api.binance.com", "https://data-api.binance.vision"]) {
    try {
      rows = await cpJson_(host + "/api/v3/klines?symbol=" + encodeURIComponent(sym) + "&interval=" + interval + "&limit=" + limit, 6000);
      break;
    } catch (e) { lastErr = e; if (isRateLimitErr_(e)) break; }
  }
  if (!Array.isArray(rows) || !rows.length) throw lastErr || new Error("Binance klines unavailable for " + sym);
  const bars = cleanBars_(rows.map(function (r) {
    return { t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) };
  }), granMs);
  const conv = await convertBars_(bars, "USDT", cur);
  if (conv.bars.length < 15) throw new Error("Binance returned too few candles");
  return { bars: conv.bars, product: sym, source: "Binance " + sym + conv.note, mult: conv.mult || 1 };
}
async function krakenBars_(ticker, cur, intervalMin) {
  const asset = { BTC: "XBT", DOGE: "XDG" }[ticker] || ticker; // Kraken asset names; pair wsname validated below
  const quotes = [String(cur).toUpperCase()];
  if (quotes[0] !== "USD") quotes.push("USD");
  let lastErr = null;
  for (const quote of quotes) {
    try {
      const wanted = asset + "/" + quote, query = asset + quote;
      const cacheKey = "v25_pair_" + query;
      let pair = null;
      const cached = edgeCache.get(cacheKey);
      if (cached) { try { pair = JSON.parse(cached); } catch (_) {} }
      if (!pair) {
        const data = await fetchJson_("https://api.kraken.com/0/public/AssetPairs?pair=" + encodeURIComponent(query));
        if (data.error && data.error.length) throw new Error(/rate limit/i.test(data.error.join(" ")) ? "Kraken rate limit" : "Kraken pair unavailable");
        const results = data.result || {};
        const keys = Object.keys(results).filter(function (k) { const pp = results[k]; return pp.wsname === wanted && pp.status === "online"; });
        if (keys.length !== 1) throw new Error("Kraken pair identity mismatch");
        pair = { key: keys[0], altname: results[keys[0]].altname, wsname: wanted };
        try { edgeCache.put(cacheKey, JSON.stringify(pair), 3600); } catch (_) {}
      }
      if (pair.wsname !== wanted || !pair.key || !pair.altname) throw new Error("Kraken pair identity mismatch");
      const data = await fetchJson_("https://api.kraken.com/0/public/OHLC?pair=" + encodeURIComponent(pair.altname) + "&interval=" + intervalMin);
      if (data.error && data.error.length) throw new Error(/rate limit/i.test(data.error.join(" ")) ? "Kraken rate limit" : "Kraken OHLC unavailable");
      const result = data.result || {};
      const keys = Object.keys(result).filter(function (k) { return k !== "last"; });
      if (keys.length !== 1 || keys[0] !== pair.key) throw new Error("Kraken OHLC pair identity mismatch");
      const rows = (result[keys[0]] || []).slice(0, -1); // final row uncommitted
      const bars = cleanBars_(rows.map(function (r) {
        return { t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[6]) };
      }), intervalMin * 60000);
      const conv = await convertBars_(bars, quote, cur);
      if (conv.bars.length < 15) throw new Error("Kraken returned too few candles");
      return { bars: conv.bars, product: wanted, altname: pair.altname, source: "Kraken " + wanted + conv.note, mult: conv.mult || 1 };
    } catch (e) { lastErr = e; if (isRateLimitErr_(e)) break; }
  }
  throw lastErr || new Error("Kraken pair unavailable");
}
function marketFromBars_(bars, price, source) {
  if (!bars || bars.length < 25 || !(price > 0)) throw new Error("Too few hourly bars for market");
  const last = bars[bars.length - 1];
  if (Date.now() - last.t > 3 * 3600000) throw new Error("Hourly bars stale");
  const day = bars.filter(function (b) { return b.t > last.t - 86400000 && b.t <= last.t; });
  if (day.length < 20) throw new Error("24h window incomplete");
  const refAt = function (msAgo) {
    const target = last.t - msAgo;
    let best = null;
    for (const b of bars) if (Math.abs(b.t - target) <= 5400000 && (!best || Math.abs(b.t - target) < Math.abs(best.t - target))) best = b;
    return best ? best.c : null;
  };
  return {
    price: price,
    high24h: Math.max(price, Math.max.apply(null, day.map(function (b) { return b.h; }))),
    low24h: Math.min(price, Math.min.apply(null, day.map(function (b) { return b.l; }))),
    change24h: n_(pctChange_(price, refAt(86400000)), 4),
    change7d: n_(pctChange_(price, refAt(7 * 86400000)), 4),
    change14d: n_(pctChange_(price, refAt(14 * 86400000)), 4),
    change30d: n_(pctChange_(price, refAt(30 * 86400000)), 4),
    source: source,
    rangeBasis: "rolling24h",
  };
}
async function coinbaseMarket_(ticker, cur) {
  const got = await coinbaseBars_(ticker, cur, 3600, 720);
  let price = got.bars[got.bars.length - 1].c;
  try {
    const t = await cpJson_("https://api.exchange.coinbase.com/products/" + encodeURIComponent(got.product) + "/ticker", 5000);
    const px = Number(t && t.price) * got.mult;
    if (px > 0 && isFinite(px)) price = px; // current trade price, same product
  } catch (_) { /* last completed close stands */ }
  return marketFromBars_(got.bars, price, got.source);
}
async function binanceMarket_(ticker, cur) {
  const got = await binanceBars_(ticker, cur, "1h", 720);
  let price = got.bars[got.bars.length - 1].c, extra = null;
  try {
    const t = await cpJson_("https://api.binance.com/api/v3/ticker/24hr?symbol=" + encodeURIComponent(got.product), 5000);
    if (t && t.symbol === got.product && Number(t.lastPrice) > 0) {
      price = Number(t.lastPrice) * got.mult;
      extra = { high24h: Number(t.highPrice) * got.mult, low24h: Number(t.lowPrice) * got.mult,
        change24h: n_(Number(t.priceChangePercent), 4) };
    }
  } catch (_) { /* bars stand */ }
  const m = marketFromBars_(got.bars, price, got.source);
  if (extra && extra.high24h > 0 && extra.low24h > 0) { m.high24h = extra.high24h; m.low24h = extra.low24h; m.change24h = extra.change24h; }
  return m;
}
async function krakenMarket_(ticker, cur) {
  const got = await krakenBars_(ticker, cur, 60);
  let price = got.bars[got.bars.length - 1].c;
  try {
    const data = await fetchJson_("https://api.kraken.com/0/public/Ticker?pair=" + encodeURIComponent(got.altname));
    const rows = data && data.result ? Object.values(data.result) : [];
    const px = rows.length === 1 ? Number(rows[0].c && rows[0].c[0]) * got.mult : NaN;
    if (px > 0 && isFinite(px)) price = px;
  } catch (_) { /* last completed close stands */ }
  return marketFromBars_(got.bars, price, got.source);
}
async function exchangeBars_(ticker, cur, gran, count, attempts) {
  const providers = [
    ["Coinbase", function () { return coinbaseBars_(ticker, cur, gran, count); }],
    ["Binance", function () { return binanceBars_(ticker, cur, gran === 86400 ? "1d" : "1h", count); }],
    ["Kraken", function () { return krakenBars_(ticker, cur, gran === 86400 ? 1440 : 60); }],
  ];
  const reasons = [];
  for (const pair of providers) {
    try {
      const got = await pair[1]();
      got.provider = pair[0];
      return got;
    } catch (e) {
      reasons.push(shortProviderReason_(pair[0], e));
      if (attempts) attempts.push({ source: pair[0], status: "FAILED", reason: bpFeedReason_(e) });
      if (isRateLimitErr_(e) && pair[0] === "Coinbase") { /* other exchanges unaffected */ }
    }
  }
  throw new Error("No exchange candles for " + ticker + " — " + reasons.join(" · "));
}
async function exchangeDailyPack_(ticker, cur) {
  const got = await exchangeBars_(ticker, cur, 86400, 61);
  const bars = got.bars.slice(-60);
  return validateDailyPack_({
    closes: bars.map(function (b) { return b.c; }),
    ats: bars.map(function (b) { return b.t; }),
    highs: bars.map(function (b) { return Math.max(b.h, b.c); }),
    source: got.source + " daily",
  });
}
async function exchangeDailyAtr_(ticker, cur) {
  const got = await exchangeBars_(ticker, cur, 86400, 61);
  return atrFromBars_(got.bars.slice(-60));
}
async function exchangeHourlyPack_(ticker, cur, attempts) {
  const got = await exchangeBars_(ticker, cur, 3600, 720, attempts);
  const pack = { closes: [], volumes: [], ats: [], bars: [] };
  got.bars.forEach(function (b) {
    pack.closes.push(b.c); pack.volumes.push(b.v);
    pack.ats.push(new Date(b.t).toISOString());
    pack.bars.push({ o: b.o, h: b.h, l: b.l, c: b.c });
  });
  const swing4h = swing4hBars_(pack.ats, pack.bars);
  const tail = validatedHourlyTail_(pack);
  const atr = atrFromBars_(tail.bars);
  if (!(atr > 0 && isFinite(atr))) throw new Error("Hourly ATR invalid");
  const support = hourlyAdx_(tail.bars, tail.ats[tail.ats.length - 1]);
  if (support) support.source = got.provider + " 60m OHLC";
  return {
    provider: got.provider,
    source: got.source + " hourly OHLC",
    note: "Candles, volume and ATR come from the same " + got.provider + " hourly series. Quote/range can use a different provider." +
      (got.source.indexOf("→") >= 0 ? " Converted at one current FX rate, not historical hourly FX." : ""),
    pack: {
      closes: tail.closes, volumes: tail.volumes, ats: tail.ats,
      ohlc: tail.bars.map(function (b, i) { return [tail.ats[tail.ats.length - tail.bars.length + i], b.o, b.h, b.l, b.c]; }),
      atrHourly: atr, trendSupport: support, swing4h: swing4h,
      volumeSource: { source: got.source + " (own volume)", status: "READY" },
    },
  };
}
/* FETCH-FALLBACK-1 (v25) END */

async function fetchClosesFromYahoo_(ticker, currency) {
  const pack = await yahooChartPack_(ticker, currency, "1d", "3mo");
  const closes = yahooClosesFromChart_(pack.chart);
  if (closes.length < 2) {
    throw new Error("Yahoo returned too few closes for " + ticker + "-" + String(currency).toUpperCase() + ".");
  }
  return closes;
}

function yahooClosesFromChart_(chart) {
  const raw = chart.indicators && chart.indicators.quote && chart.indicators.quote[0];
  return ((raw && raw.close) || [])
    .filter(function (p) {
      return p != null && !isNaN(Number(p));
    })
    .map(function (p) {
      return Number(p);
    });
}

/**
 * Yahoo crypto: try TICKER-GBP first; many alts only list TICKER-USD.
 * Convert USD → GBP via GBPUSD=X (USD per 1 GBP).
 */
async function yahooChart_(ticker, currency, interval, range) {
  return (await yahooChartPack_(ticker, currency, interval, range)).chart;
}

async function yahooChartPack_(ticker, currency, interval, range) {
  const cur = String(currency || "gbp").toUpperCase();
  const sym = String(ticker || "SOL").toUpperCase();
  const errors = [];
  try {
    return {
      chart: await yahooChartSymbol_(sym + "-" + cur, interval, range),
      viaUsd: false,
    };
  } catch (err) {
    errors.push(err.message);
  }
  if (cur === "GBP") {
    try {
      const usdChart = await yahooChartSymbol_(sym + "-USD", interval, range);
      let mult = 1;
      if (cur === "GBP") {
        const usdPerGbp = await yahooUsdPerGbp_();
        if (!(usdPerGbp > 0)) throw new Error("No GBPUSD FX rate.");
        mult = 1 / usdPerGbp;
      }
      return {
        chart: scaleYahooChart_(usdChart, mult),
        viaUsd: true,
      };
    } catch (err) {
      errors.push(err.message);
    }
  }
  throw new Error(
    "Yahoo had no chart for " +
      sym +
      "-" +
      cur +
      (errors.length ? " (" + errors.join(" | ") + ")" : "") +
      "."
  );
}

async function yahooChartSymbol_(yahooSymbol, interval, range) {
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(yahooSymbol) +
    "?interval=" +
    encodeURIComponent(interval || "1d") +
    "&range=" +
    encodeURIComponent(range || "3mo");
  const data = await fetchJson_(url);
  const result = data.chart && data.chart.result && data.chart.result[0];
  if (!result) throw new Error("Yahoo empty result for " + yahooSymbol + ".");
  if(String(result.meta && result.meta.symbol || "").toUpperCase() !== String(yahooSymbol).toUpperCase())throw new Error("Yahoo symbol mismatch");
  if(yahooSymbol.indexOf("-")>=0 && String(result.meta && result.meta.currency || "").toUpperCase()!==String(yahooSymbol).split("-").pop().toUpperCase())throw new Error("Yahoo currency mismatch");
  const err = data.chart && data.chart.error;
  if (err && err.description) throw new Error("Yahoo " + yahooSymbol + ": " + err.description);
  return result;
}

/** USD per 1 GBP from Yahoo GBPUSD=X. Cached ~1h. */
async function yahooUsdPerGbp_() {
  const cache = edgeCache;
  const hit = cache.get("fx_usd_per_gbp");
  if (hit && Number(hit) > 0) return Number(hit);
  const chart = await yahooChartSymbol_("GBPUSD=X", "1d", "5d");
  const meta = chart.meta || {};
  let rate = Number(meta.regularMarketPrice);
  if (!(rate > 0)) {
    const closes = yahooClosesFromChart_(chart);
    rate = closes.length ? Number(closes[closes.length - 1]) : 0;
  }
  if (!(rate > 0)) throw new Error("Yahoo GBPUSD=X had no rate.");
  cache.put("fx_usd_per_gbp", String(rate), 3600);
  return rate;
}

function scaleYahooChart_(chart, mult) {
  if (!(mult > 0) || mult === 1) return chart;
  const out = JSON.parse(JSON.stringify(chart));
  const meta = out.meta || {};
  [
    "regularMarketPrice",
    "regularMarketDayHigh",
    "regularMarketDayLow",
    "chartPreviousClose",
    "previousClose",
  ].forEach(function (k) {
    if (meta[k] != null && !isNaN(Number(meta[k]))) meta[k] = Number(meta[k]) * mult;
  });
  out.meta = meta;
  const quote = out.indicators && out.indicators.quote && out.indicators.quote[0];
  if (quote) {
    ["open", "high", "low", "close"].forEach(function (k) {
      if (!quote[k]) return;
      quote[k] = quote[k].map(function (v) {
        return v == null || isNaN(Number(v)) ? v : Number(v) * mult;
      });
    });
  }
  return out;
}

function isRateLimitErr_(err) {
  const msg = String((err && err.message) || err || "");
  return msg.indexOf("429") >= 0 || /rate limit/i.test(msg);
}

async function fetchJson_(url) {
  /* FETCH-FALLBACK-1 (v25): after a CoinGecko 429, fail fast for 60s so
     exchange fallbacks answer instead of every later CoinGecko call in
     the same Fetch sleeping through retries. */
  if (url.indexOf("coingecko.com") !== -1) {
    const until = Number(edgeCache.get("cg_cooldown_until") || 0);
    if (until > Date.now()) throw new Error("api.coingecko.com 429 rate limit (cooldown)");
  }
  const headers = {
    Accept: "application/json",
    "User-Agent": "Mozilla/5.0 (compatible; CryptoScalpingJournal/1.0)",
  };
  const demoKey = Deno.env.get("COINGECKO_DEMO_KEY");
  if (demoKey && url.indexOf("coingecko.com") !== -1) {
    headers["x-cg-demo-api-key"] = demoKey;
  }
  const options = { redirect: "follow", headers: headers, signal: AbortSignal.timeout(8000) }; // FAST-PRICES-1
  let res = await fetch(url, options);
  let code = res.status;
  // Free CoinGecko is strict — back off harder before Yahoo fallback.
  if (code === 429) {
    await sleep(2500);
    res = await fetch(url, Object.assign({}, options, { signal: AbortSignal.timeout(8000) }));
    code = res.status;
  }
  if (code === 429) {
    await sleep(4000);
    res = await fetch(url, Object.assign({}, options, { signal: AbortSignal.timeout(8000) }));
    code = res.status;
  }
  const text = await res.text();
  if (code !== 200) {
    const host = url.split("/")[2] || "source";
    if (code === 429 && url.indexOf("coingecko.com") !== -1) {
      try { edgeCache.put("cg_cooldown_until", String(Date.now() + 60000), 60); } catch (_) {}
    }
    /* FETCH-FALLBACK-1 (v25): short reason only — never dump the raw
       provider JSON body onto John's screen. */
    throw new Error(host + " " + code + (code === 429 ? " rate limit" : code === 404 ? " not found" : ""));
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error("Invalid JSON from " + (url.split("/")[2] || "source") + ".");
  }
}
function n_(value, digits) {
  if (value == null || value === "" || !isFinite(Number(value))) return null;
  const factor = Math.pow(10, digits == null ? 4 : digits);
  return Math.round(Number(value) * factor) / factor;
}

function pctChange_(now, then) {
  if (!(Number(now) > 0) || !(Number(then) > 0)) return null;
  return ((Number(now) - Number(then)) / Number(then)) * 100;
}

/** Wilder ADX/DMI(14), only from completed contiguous validated OHLC. */
function hourlyAdx_(bars, at) {
  const period=14;
  if (!bars || bars.length < 42 || !at) return null; // extra warm-up beyond first ADX
  let tr=0,plus=0,minus=0,dxs=[],adx=null,pdi=0,mdi=0;
  for(let i=1;i<bars.length;i++) {
    const b=bars[i],a=bars[i-1];
    if (![b.h,b.l,b.c,a.h,a.l,a.c].every(function(v){return v!=null && isFinite(Number(v)) && Number(v)>0;})) return null;
    const range=Math.max(b.h-b.l,Math.abs(b.h-a.c),Math.abs(b.l-a.c));
    const up=b.h-a.h,down=a.l-b.l,p=up>down&&up>0?up:0,m=down>up&&down>0?down:0;
    if(i<=period){tr+=range;plus+=p;minus+=m;}else{tr=tr-tr/period+range;plus=plus-plus/period+p;minus=minus-minus/period+m;}
    if(i>=period){
      pdi=tr>0?100*plus/tr:0;mdi=tr>0?100*minus/tr:0;
      const dx=pdi+mdi>0?100*Math.abs(pdi-mdi)/(pdi+mdi):0;
      if(adx==null){dxs.push(dx);if(dxs.length===period)adx=dxs.reduce(function(a,b){return a+b;},0)/period;}
      else adx=(adx*(period-1)+dx)/period;
    }
  }
  return adx==null?null:{version:1,adx:adx,plus:pdi,minus:mdi,at:at,source:'Yahoo 60m OHLC',period:14,smoothing:'Wilder'};
}


/* CLIMATE-PLUS-1 · extra public context for the Market climate. Display only: nothing here feeds the
   entry verdict, Gates, sizing or tickets. Sources: Coinbase Exchange candles (hourly volume, volatility,
   backdrop trends) and OKX perpetual-swap funding / open interest. Every call has a short timeout and is
   cached briefly; a failure only leaves that one reading Unknown and is listed in climateCtx.errors. */
function cpMsg_(e) { return String((e && e.message) || e || "failed"); }
async function cpJson_(url, ms) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; CryptoScalpingJournal/1.0)" },
    signal: AbortSignal.timeout(ms || 5000),
  });
  const text = await res.text(), host = url.split("/")[2] || "source";
  if (res.status !== 200) throw new Error(host + " " + res.status);
  try { return JSON.parse(text); } catch (e) { throw new Error("Invalid JSON from " + host + "."); }
}
async function cpCached_(key, seconds, make) {
  const hit = edgeCache.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* refetch */ } }
  const value = await make();
  try { edgeCache.put(key, JSON.stringify(value), seconds); } catch (e) { /* cache is best effort */ }
  return value;
}
/** Completed Coinbase candles, oldest first: [{t(ms),o,h,l,c,v}]. The current, unfinished candle is excluded. */
function cpCoinbaseCandles_(product, gran, count) {
  return cpCached_("cp_cb_" + product + "_" + gran + "_" + count, gran === 3600 ? 300 : 900, async function () {
    const nowSec = Math.floor(Date.now() / 1000), cutoff = nowSec - (nowSec % gran), jobs = [];
    for (let k = 0; k < Math.ceil(count / 300); k++) {
      const end = cutoff - k * 300 * gran, start = end - 300 * gran;
      jobs.push(cpJson_("https://api.exchange.coinbase.com/products/" + encodeURIComponent(product) +
        "/candles?granularity=" + gran + "&start=" + start + "&end=" + end, 5000));
    }
    const pages = await Promise.all(jobs), byT = {};
    pages.forEach(function (rows) {
      if (!Array.isArray(rows)) throw new Error("Coinbase candles unavailable");
      rows.forEach(function (r) { // [time, low, high, open, close, volume]
        if (!Array.isArray(r) || r.length < 6) return;
        const t = Number(r[0]), l = Number(r[1]), h = Number(r[2]), o = Number(r[3]), c = Number(r[4]), v = Number(r[5]);
        if (!isFinite(t) || t % gran !== 0 || t >= cutoff) return;
        if (![o, h, l, c].every(function (x) { return x > 0 && isFinite(x); }) || h < l || c > h || c < l) return;
        byT[t] = { t: t * 1000, o: o, h: h, l: l, c: c, v: v > 0 && isFinite(v) ? v : null };
      });
    });
    const out = Object.keys(byT).map(Number).sort(function (a, b) { return a - b; }).map(function (t) { return byT[t]; });
    if (!out.length) throw new Error("Coinbase returned no completed candles");
    return out.slice(-count);
  });
}
/** Coin in the display currency first, then the USD market. Volume is in coin units either way. */
async function cpCoinbaseProduct_(ticker, cur, gran, count) {
  const tries = [ticker + "-" + String(cur).toUpperCase()];
  if (String(cur).toLowerCase() !== "usd") tries.push(ticker + "-USD");
  let last = null;
  for (const product of tries) {
    try { return { product: product, bars: await cpCoinbaseCandles_(product, gran, count) }; }
    catch (e) { last = e; if (isRateLimitErr_(e)) break; }
  }
  throw last || new Error("No Coinbase market");
}
/** Replace an hourly pack's volumes with Coinbase volume for the same hours. Never throws. */
async function cpOverlayVolume_(p, ticker, cur, own) {
  try {
    const got = await cpCoinbaseProduct_(ticker, cur, 3600, 300), byT = {};
    got.bars.forEach(function (b) { byT[b.t] = b.v; });
    let matched = 0;
    const vols = (p.ats || []).map(function (at) {
      const v = byT[Date.parse(at)];
      if (v != null && v > 0) { matched++; return v; }
      return null; // an hour Coinbase did not report stays missing
    });
    if (matched < Math.min(15, vols.length)) throw new Error("Coinbase volume did not cover the hourly window");
    p.volumes = vols;
    p.volumeSource = { source: "Coinbase " + got.product, status: "READY", matched: matched, count: vols.length };
  } catch (e) {
    p.volumeSource = { source: own + " (own volume)", status: "FALLBACK", reason: bpFeedReason_(e) };
  }
  return p;
}
function cpEma_(values, n) {
  if (values.length < n) return [];
  const k = 2 / (n + 1), out = [];
  let e = values.slice(0, n).reduce(function (a, b) { return a + b; }, 0) / n;
  out.push(e);
  for (let i = n; i < values.length; i++) { e = values[i] * k + e * (1 - k); out.push(e); }
  return out;
}
/** Close vs a 20-period EMA and that EMA three periods earlier. The app decides what it means. */
function cpTrend_(bars, source, product) {
  if (!bars || bars.length < 24) throw new Error("Too few candles for a trend");
  const closes = bars.map(function (b) { return b.c; }), e = cpEma_(closes, 20);
  /* HONESTY-1: the EMA is in the pair's currency (often USD, not GBP);
     carry it explicitly so the app never labels it £ by default. */
  const currency = product && product.indexOf("-") > 0 ? product.split("-")[1].toUpperCase() : null;
  return { close: closes[closes.length - 1], ema: e[e.length - 1], emaPrev: e[e.length - 4],
    at: new Date(bars[bars.length - 1].t).toISOString(), n: bars.length, source: source, currency: currency };
}
/** Complete UTC 4-hour candles from four consecutive completed hours. */
function cpFourHour_(bars) {
  const groups = {}, keys = [];
  bars.forEach(function (b) { const k = Math.floor(b.t / 14400000); if (!groups[k]) { groups[k] = []; keys.push(k); } groups[k].push(b); });
  return keys.filter(function (k) { return groups[k].length === 4; })
    .map(function (k) { const g = groups[k]; return { t: k * 14400000, c: g[3].c }; });
}
/** Hourly ATR(14, Wilder) now, and where it ranks among this window's earlier hourly ATRs. */
function cpVolatility_(got) {
  const bars = got.bars;
  if (bars.length < 14 + 168) throw new Error("Need at least a week of hourly candles");
  const atrs = [];
  let a = null, trSum = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], pc = bars[i - 1].c, tr = Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
    if (i <= 14) { trSum += tr; if (i === 14) { a = trSum / 14; atrs.push(a); } }
    else { a = (a * 13 + tr) / 14; atrs.push(a); }
  }
  const now = atrs[atrs.length - 1], last = bars[bars.length - 1];
  const below = atrs.filter(function (x) { return x <= now; }).length;
  return { atr: now, atrPct: now / last.c * 100, pctl: Math.round(below / atrs.length * 100), hours: atrs.length,
    currency: got.product.split("-")[1], at: new Date(last.t).toISOString(), source: "Coinbase " + got.product + " hourly" };
}
/* DERIV-SENT-1 (v12) helpers. Real free public sources only; any failure
   leaves that reading null (Unavailable in the app), never invented. */
/** Last completed hourly [ts, ratio] row -> {ratio, longPct, at}. */
function cpLsRow_(payload) {
  const rows = (payload && payload.code === "0" && payload.data || [])
    .map(function (r) { return [Number(r[0]), Number(r[1])]; })
    .filter(function (r) { return isFinite(r[0]) && r[1] > 0; })
    .sort(function (a, b) { return b[0] - a[0]; });
  const done = rows.filter(function (r) { return r[0] + 3600000 <= Date.now(); })[0];
  if (!done) return null;
  return { ratio: done[1], longPct: done[1] / (1 + done[1]) * 100, at: new Date(done[0]).toISOString() };
}
/** alternative.me Crypto Fear & Greed (Bitcoin sentiment, daily, free, attribution required). */
function cpFearGreed_() {
  return cpCached_("cp_fng", 3600, async function () {
    const j = await cpJson_("https://api.alternative.me/fng/?limit=2", 5000);
    const rows = (j && j.data || []).map(function (r) {
      return { value: Number(r.value), classification: String(r.value_classification || ""),
        at: new Date(Number(r.timestamp) * 1000).toISOString() };
    }).filter(function (r) { return isFinite(r.value) && r.value >= 0 && r.value <= 100 && isFinite(Date.parse(r.at)); });
    if (!rows.length) throw new Error("Fear & Greed unavailable");
    return { value: rows[0].value, classification: rows[0].classification, at: rows[0].at,
      prevValue: rows[1] ? rows[1].value : null, source: "alternative.me" };
  });
}
/** Relative strength vs BTC from aligned completed daily closes (same currency only). */
function cpVsBtc_(coin, btc) {
  const cur = function (x) { return x.product.split("-")[1] || ""; };
  if (cur(coin) !== cur(btc)) throw new Error("Coin/BTC daily currencies differ");
  const bByT = {}; btc.bars.forEach(function (b) { bByT[b.t] = b.c; });
  const pairs = coin.bars.filter(function (b) { return bByT[b.t] > 0; })
    .map(function (b) { return { t: b.t, c: b.c, b: bByT[b.t] }; });
  if (pairs.length < 31) throw new Error("Too few aligned daily closes vs BTC");
  const ret = function (k, n) { return (pairs[pairs.length - 1][k] / pairs[pairs.length - 1 - n][k] - 1) * 100; };
  const xs = [], ys = [];
  for (let i = pairs.length - 30; i < pairs.length; i++) {
    xs.push(pairs[i].b / pairs[i - 1].b - 1); ys.push(pairs[i].c / pairs[i - 1].c - 1);
  }
  const mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
  const my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length;
  let cov = 0, vx = 0, vy = 0;
  for (let i = 0; i < xs.length; i++) { cov += (xs[i] - mx) * (ys[i] - my); vx += (xs[i] - mx) ** 2; vy += (ys[i] - my) ** 2; }
  if (!(vx > 0) || !(vy > 0)) throw new Error("No variance vs BTC");
  return { rs7: ret("c", 7) - ret("b", 7), rs30: ret("c", 30) - ret("b", 30),
    beta: cov / vx, corr: cov / Math.sqrt(vx * vy), n: xs.length,
    at: new Date(pairs[pairs.length - 1].t).toISOString(),
    source: "Coinbase " + coin.product + " vs " + btc.product + " daily" };
}
/* POSITIONING-FALLBACK-1 (v21): one failed call must not blank the whole
   reading. Each provider's funding / history / OI / long-short calls are
   settled separately; funding alone is a valid reading. Provider chain
   OKX -> Bybit -> Binance, first provider with a real funding rate wins,
   source labelled, never blended. Same payload shape the v12 stat cells
   and Climate Positioning already read (one fetch, reused everywhere). */
function cpFundingStats_(funding, histRows) {
  const hist = histRows.map(function (x) { return x.v; });
  const histTimes = histRows.map(function (x) { return x.t; }).filter(function (t) { return isFinite(t) && t > 0; }).sort(function (a, b) { return a - b; });
  let fundingZ = null;
  if (hist.length >= 20) {
    const mean = hist.reduce(function (a, b) { return a + b; }, 0) / hist.length;
    const sd = Math.sqrt(hist.reduce(function (a, b) { return a + (b - mean) ** 2; }, 0) / hist.length);
    if (sd > 0) fundingZ = (funding - mean) / sd;
  }
  let intervalH = null;
  if (histTimes.length >= 3) {
    const diffs = [];
    for (let i = 1; i < histTimes.length; i++) { const d = (histTimes[i] - histTimes[i - 1]) / 3600000; if (d > 0 && d <= 24) diffs.push(d); }
    if (diffs.length) { diffs.sort(function (a, b) { return a - b; }); intervalH = diffs[Math.floor(diffs.length / 2)]; }
  }
  return { fundingAvg: hist.length ? hist.reduce(function (a, b) { return a + b; }, 0) / hist.length : null,
    fundingN: hist.length, fundingZ: fundingZ,
    fundingHistFrom: histTimes.length ? new Date(histTimes[0]).toISOString() : null,
    fundingHistTo: histTimes.length ? new Date(histTimes[histTimes.length - 1]).toISOString() : null,
    intervalH: intervalH };
}
function cpOiStats_(oi) { // [[tsMs, usdOrUnits]] ascending; change is unitless
  if (!oi.length) return { oiUsd: null, oiChg24: null, oiAt: null };
  const lastOi = oi[oi.length - 1];
  const dayAgo = oi.filter(function (r) { return Math.abs(r[0] - (lastOi[0] - 86400000)) <= 5400000; })
    .sort(function (a, b) { return Math.abs(a[0] - (lastOi[0] - 86400000)) - Math.abs(b[0] - (lastOi[0] - 86400000)); })[0];
  return { oiUsd: lastOi[1], oiAt: new Date(lastOi[0]).toISOString(),
    oiChg24: dayAgo ? (lastOi[1] / dayAgo[1] - 1) * 100 : null };
}
function cpLsPct_(longPct, atMs) {
  if (!(longPct > 0 && longPct < 100) || !(atMs > 0)) return null;
  if (atMs + 3600000 > Date.now()) return null; // completed hour only
  return { ratio: longPct / (100 - longPct), longPct: longPct, at: new Date(atMs).toISOString() };
}
async function cpOkxPositioning_(ticker) {
  const inst = ticker + "-USDT-SWAP", base = "https://www.okx.com/api/v5/";
  const r = await Promise.allSettled([
    cpJson_(base + "public/funding-rate?instId=" + encodeURIComponent(inst), 5000),
    cpJson_(base + "public/funding-rate-history?instId=" + encodeURIComponent(inst) + "&limit=90", 5000),
    cpJson_(base + "rubik/stat/contracts/open-interest-volume?ccy=" + encodeURIComponent(ticker) + "&period=1H", 5000),
    cpJson_(base + "rubik/stat/contracts/long-short-account-ratio-contract?instId=" + encodeURIComponent(inst) + "&period=1H", 5000),
    cpJson_(base + "rubik/stat/contracts/long-short-account-ratio-contract-top-trader?instId=" + encodeURIComponent(inst) + "&period=1H", 5000),
  ]);
  const val = function (i) { return r[i].status === "fulfilled" ? r[i].value : null; };
  const fr = val(0) && val(0).code === "0" && val(0).data && val(0).data[0];
  if (!fr || fr.instId !== inst) throw new Error("OKX funding unavailable for " + inst);
  const funding = Number(fr.fundingRate) * 100;
  if (!isFinite(funding)) throw new Error("OKX funding invalid");
  const histRows = (val(1) && val(1).code === "0" && val(1).data || [])
    .map(function (x) { return { v: Number(x.realizedRate) * 100, t: Number(x.fundingTime) }; })
    .filter(function (x) { return isFinite(x.v); });
  const oi = (val(2) && val(2).code === "0" && val(2).data || []).map(function (x) { return [Number(x[0]), Number(x[1])]; })
    .filter(function (x) { return isFinite(x[0]) && x[1] > 0; }).sort(function (a, b) { return a[0] - b[0]; });
  const stats = cpFundingStats_(funding, histRows), oiStats = cpOiStats_(oi);
  const interval = (Number(fr.nextFundingTime) - Number(fr.fundingTime)) / 3600000;
  return Object.assign({ funding: funding, lsCrowd: cpLsRow_(val(3)), lsTop: cpLsRow_(val(4)),
    at: new Date(Number(fr.ts) || Date.now()).toISOString(), source: "OKX " + inst, provider: "OKX",
    oiScope: "all " + ticker + " contracts (OKX Rubik), not only " + inst }, stats, oiStats,
    { intervalH: interval > 0 && interval <= 24 ? interval : (stats.intervalH || 8) });
}
async function cpBybitPositioning_(ticker) {
  const sym = ticker + "USDT", base = "https://api.bybit.com/v5/market/";
  const r = await Promise.allSettled([
    cpJson_(base + "tickers?category=linear&symbol=" + encodeURIComponent(sym), 5000),
    cpJson_(base + "funding/history?category=linear&symbol=" + encodeURIComponent(sym) + "&limit=90", 5000),
    cpJson_(base + "open-interest?category=linear&symbol=" + encodeURIComponent(sym) + "&intervalTime=1h&limit=25", 5000),
    cpJson_(base + "account-ratio?category=linear&symbol=" + encodeURIComponent(sym) + "&period=1h&limit=5", 5000),
  ]);
  const val = function (i) { return r[i].status === "fulfilled" ? r[i].value : null; };
  const list = function (j) { return j && j.retCode === 0 && j.result && Array.isArray(j.result.list) ? j.result.list : []; };
  const tk = list(val(0))[0];
  if (!tk || tk.symbol !== sym) throw new Error("Bybit funding unavailable for " + sym);
  const funding = Number(tk.fundingRate) * 100;
  if (!isFinite(funding)) throw new Error("Bybit funding invalid");
  const histRows = list(val(1)).map(function (x) { return { v: Number(x.fundingRate) * 100, t: Number(x.fundingRateTimestamp) }; })
    .filter(function (x) { return isFinite(x.v); });
  const oiUnits = list(val(2)).map(function (x) { return [Number(x.timestamp), Number(x.openInterest)]; })
    .filter(function (x) { return isFinite(x[0]) && x[1] > 0; }).sort(function (a, b) { return a[0] - b[0]; });
  const oiStats = cpOiStats_(oiUnits);
  const oiValue = Number(tk.openInterestValue);
  if (oiValue > 0) oiStats.oiUsd = oiValue; // USD value now; 24h change from coin-unit history
  const lsRow = list(val(3)).map(function (x) { return [Number(x.timestamp), Number(x.buyRatio) * 100]; })
    .filter(function (x) { return isFinite(x[0]) && x[1] > 0; }).sort(function (a, b) { return b[0] - a[0]; })[0];
  const stats = cpFundingStats_(funding, histRows);
  return Object.assign({ funding: funding, lsCrowd: lsRow ? cpLsPct_(lsRow[1], lsRow[0]) : null, lsTop: null,
    at: new Date().toISOString(), source: "Bybit " + sym, provider: "Bybit",
    oiScope: "Bybit " + sym + " linear perpetual only" }, stats, oiStats,
    { intervalH: stats.intervalH || 8 });
}
async function cpBinancePositioning_(ticker) {
  const sym = ticker + "USDT", base = "https://fapi.binance.com/";
  const r = await Promise.allSettled([
    cpJson_(base + "fapi/v1/premiumIndex?symbol=" + encodeURIComponent(sym), 5000),
    cpJson_(base + "fapi/v1/fundingRate?symbol=" + encodeURIComponent(sym) + "&limit=90", 5000),
    cpJson_(base + "futures/data/openInterestHist?symbol=" + encodeURIComponent(sym) + "&period=1h&limit=25", 5000),
    cpJson_(base + "futures/data/globalLongShortAccountRatio?symbol=" + encodeURIComponent(sym) + "&period=1h&limit=5", 5000),
    cpJson_(base + "futures/data/topLongShortAccountRatio?symbol=" + encodeURIComponent(sym) + "&period=1h&limit=5", 5000),
  ]);
  const val = function (i) { return r[i].status === "fulfilled" ? r[i].value : null; };
  const pi = val(0);
  if (!pi || pi.symbol !== sym) throw new Error("Binance funding unavailable for " + sym);
  const funding = Number(pi.lastFundingRate) * 100;
  if (!isFinite(funding)) throw new Error("Binance funding invalid");
  const histRows = (Array.isArray(val(1)) ? val(1) : [])
    .map(function (x) { return { v: Number(x.fundingRate) * 100, t: Number(x.fundingTime) }; })
    .filter(function (x) { return isFinite(x.v); });
  const oi = (Array.isArray(val(2)) ? val(2) : [])
    .map(function (x) { return [Number(x.timestamp), Number(x.sumOpenInterestValue)]; })
    .filter(function (x) { return isFinite(x[0]) && x[1] > 0; }).sort(function (a, b) { return a[0] - b[0]; });
  const ls = function (j) {
    const row = (Array.isArray(j) ? j : []).map(function (x) { return [Number(x.timestamp), Number(x.longAccount) * 100]; })
      .filter(function (x) { return isFinite(x[0]) && x[1] > 0; }).sort(function (a, b) { return b[0] - a[0]; })[0];
    return row ? cpLsPct_(row[1], row[0]) : null;
  };
  const stats = cpFundingStats_(funding, histRows);
  return Object.assign({ funding: funding, lsCrowd: ls(val(3)), lsTop: ls(val(4)),
    at: new Date(Number(pi.time) || Date.now()).toISOString(), source: "Binance " + sym, provider: "Binance",
    oiScope: "Binance " + sym + " perpetual only" }, stats, cpOiStats_(oi),
    { intervalH: stats.intervalH || 8 });
}
function cpPositioning_(ticker) {
  return cpCached_("cp_pos_" + ticker, 300, async function () {
    const providers = [["OKX", cpOkxPositioning_], ["Bybit", cpBybitPositioning_], ["Binance", cpBinancePositioning_]];
    const reasons = [];
    for (const pair of providers) {
      try { return await pair[1](ticker); }
      catch (e) { reasons.push(pair[0] + ": " + cpMsg_(e)); if (isRateLimitErr_(e)) break; }
    }
    throw new Error("No perpetual positioning source (" + reasons.join("; ") + ")");
  });
}
/** Small summary for the climate readings; arrays stay on the server. Never rejects. */
async function cpClimateCtx_(coinId, vs, ticker) {
  const id = String(coinId || "solana"), cur = String(vs || "gbp").toLowerCase(), sym = String(ticker || "SOL").toUpperCase();
  const ctx = { version: 3, retrievedAt: new Date().toISOString(), volatility: null, backdrop: null, positioning: null, fearGreed: null, vsBtc: null, errors: [] };
  try {
    /* CLIMATE-FILLS-1 (v19): identity is decoupled from the Kraken map.
       Coinbase product existence (SYM-USD candles returning data) and the
       OKX SYM-USDT-SWAP instrument are their own identity checks; a coin
       with neither simply records that reason per reading instead of the
       whole context being skipped for not being on a hard-coded list. */
    const r = await Promise.allSettled([
      cpCoinbaseProduct_(sym, cur, 3600, 720),
      cpCoinbaseProduct_(sym, cur, 86400, 60),
      sym === "BTC" ? Promise.resolve(null) : cpCoinbaseProduct_("BTC", cur, 86400, 60),
      cpPositioning_(sym),
      cpFearGreed_(),
    ]);
    const why = function (x) { return bpFeedReason_(x.reason); };
    if (r[0].status === "fulfilled") {
      try { ctx.volatility = cpVolatility_(r[0].value); } catch (e) { ctx.errors.push("Volatility: " + cpMsg_(e)); }
    } else ctx.errors.push("Volatility: " + why(r[0]));
    const bd = { coin: null, h4: null, btc: null };
    if (r[1].status === "fulfilled") { try { bd.coin = cpTrend_(r[1].value.bars, "Coinbase " + r[1].value.product + " daily", r[1].value.product); } catch (e) { ctx.errors.push("Backdrop daily: " + cpMsg_(e)); } }
    else ctx.errors.push("Backdrop daily: " + why(r[1]));
    if (r[0].status === "fulfilled") { try { bd.h4 = cpTrend_(cpFourHour_(r[0].value.bars), "Coinbase " + r[0].value.product + " 4-hour", r[0].value.product); } catch (e) { ctx.errors.push("Backdrop 4-hour: " + cpMsg_(e)); } }
    if (r[2].status === "fulfilled" && r[2].value) { try { bd.btc = cpTrend_(r[2].value.bars, "Coinbase " + r[2].value.product + " daily", r[2].value.product); } catch (e) { ctx.errors.push("Backdrop BTC: " + cpMsg_(e)); } }
    else if (r[2].status === "rejected") ctx.errors.push("Backdrop BTC: " + why(r[2]));
    if (bd.coin || bd.h4 || bd.btc) ctx.backdrop = bd;
    if (r[3].status === "fulfilled") ctx.positioning = r[3].value;
    else ctx.errors.push("Positioning: " + why(r[3]));
    if (r[4].status === "fulfilled") ctx.fearGreed = r[4].value;
    else ctx.errors.push("Fear & Greed: " + why(r[4]));
    if (sym !== "BTC" && r[1].status === "fulfilled" && r[2].status === "fulfilled" && r[2].value) {
      try { ctx.vsBtc = cpVsBtc_(r[1].value, r[2].value); } catch (e) { ctx.errors.push("vs BTC: " + cpMsg_(e)); }
    }
  } catch (e) {
    ctx.errors.push("Context failed: " + bpFeedReason_(e));
  }
  return ctx;
}

function jsonResponse(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
      "access-control-allow-methods": "POST, OPTIONS",
    }, headers || {}),
  });
}

function cleanText(value, fallback, maxLength) {
  const text = String(value == null ? fallback || "" : value).trim();
  return text.slice(0, maxLength || 200);
}

function validateMarketArgs(args) {
  if (!Array.isArray(args) || args.length < 3) {
    throw new Error("Market-data request needs coin id, quote currency and ticker.");
  }
  const coinId = cleanText(args[0], "", 80).toLowerCase();
  const vs = cleanText(args[1], "gbp", 10).toLowerCase();
  const ticker = cleanText(args[2], "", 16).toUpperCase();
  if (!/^[a-z0-9-]{2,60}$/.test(coinId)) throw new Error("Invalid coin id.");
  if (!/^(gbp|usd|eur)$/.test(vs)) throw new Error("Unsupported quote currency.");
  if (!/^[A-Z0-9]{2,12}$/.test(ticker)) throw new Error("Invalid coin ticker.");
  return [coinId, vs, ticker];
}

/**
 * FAST-PRICES-1 (v6) · batch quote pass. One CoinGecko /coins/markets call
 * prices up to 50 coins (ids= list); larger lists chunk sequentially.
 * Price/range/change only — this never supplies evidence, so a fresh batch
 * price cannot make a verdict ready. Versioned operation name: old clients
 * never call it, new clients feature-detect the error and fall back.
 */
async function batchQuotesV1(coins, vs) {
  const currency = String(vs || "gbp").toLowerCase();
  if (!/^(gbp|usd|eur)$/.test(currency)) throw new Error("Unsupported quote currency.");
  const wanted = [];
  const seen = {};
  (Array.isArray(coins) ? coins : []).slice(0, 200).forEach((c) => {
    const id = cleanText(c && c.id, "", 80).toLowerCase();
    const ticker = cleanText(c && c.ticker, "", 16).toUpperCase();
    if (!/^[a-z0-9-]{2,60}$/.test(id) || !/^[A-Z0-9]{2,12}$/.test(ticker) || seen[id]) return;
    seen[id] = 1;
    wanted.push({ id: id, ticker: ticker });
  });
  if (!wanted.length) throw new Error("batchQuotesV1 needs at least one valid coin.");
  const byId = {};
  for (let i = 0; i < wanted.length; i += 50) {
    const chunk = wanted.slice(i, i + 50);
    const url = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=" +
      encodeURIComponent(currency) + "&ids=" +
      chunk.map((c) => encodeURIComponent(c.id)).join(",") +
      "&price_change_percentage=24h,7d,14d,30d&per_page=250";
    const rows = await fetchJson_(url);
    (Array.isArray(rows) ? rows : []).forEach((row) => { if (row && row.id) byId[String(row.id).toLowerCase()] = row; });
  }
  const quotes = [], missing = [];
  wanted.forEach((c) => {
    const row = byId[c.id];
    if (!row || !(Number(row.current_price) > 0)) { missing.push(c.ticker); return; }
    quotes.push({
      id: c.id, ticker: c.ticker,
      price: Number(row.current_price),
      high24h: Number(row.high_24h) > 0 ? Number(row.high_24h) : null, low24h: Number(row.low_24h) > 0 ? Number(row.low_24h) : null,
      change24h: n_(row.price_change_percentage_24h_in_currency, 4),
      change7d: n_(row.price_change_percentage_7d_in_currency, 4),
      change14d: n_(row.price_change_percentage_14d_in_currency, 4),
      change30d: n_(row.price_change_percentage_30d_in_currency, 4),
      source: "CoinGecko batch", rangeBasis: "rolling24h",
    });
  });
  return { version: 1, quotes: quotes, missing: missing, at: new Date().toISOString() };
}


/**
 * SERVER-CACHE-1 (v7) · background Scout refresh, invoked by Supabase Cron
 * (pg_cron + pg_net) every 5 minutes. Accepted ONLY with the service-role
 * bearer token; a regular user JWT is rejected for this operation even
 * though platform verify_jwt stays on for every operation.
 *
 * Each run: batch-price every saved coin (1 CoinGecko call per 50), then
 * refresh evidence for ~4 oldest/priority coins (open trades, watching
 * plans, favourites first). Quote upserts never touch evidence columns and
 * evidence upserts never touch quote columns, so price freshness and
 * evidence freshness stay honestly separate. A singleton lease prevents
 * overlapping runs; a provider 429 persists a cooldown instead of
 * hammering. Setup: supabase/SERVER_CACHE_SETUP.md.
 */
const CRON_CATALOG_IDS = { SOL:"solana",ETH:"ethereum",BTC:"bitcoin",XRP:"ripple",ADA:"cardano",AVAX:"avalanche-2",LINK:"chainlink",DOGE:"dogecoin",DOT:"polkadot",MATIC:"matic-network",ATOM:"cosmos",LTC:"litecoin",MANA:"decentraland",SAND:"the-sandbox",UNI:"uniswap",AAVE:"aave",NEAR:"near",APT:"aptos",ARB:"arbitrum",OP:"optimism",INJ:"injective-protocol",FET:"fetch-ai",RENDER:"render-token",TON:"the-open-network",SUI:"sui",SEI:"sei-network",IMX:"immutable-x",GRT:"the-graph",FIL:"filecoin",ALGO:"algorand",XLM:"stellar",HBAR:"hedera-hashgraph",VET:"vechain",PEPE:"pepe",SHIB:"shiba-inu",WIF:"dogwifcoin",BONK:"bonk" };
const CRON_MAX_USERS = 20;
const CRON_MAX_COINS_PER_USER = 120;
const CRON_EVIDENCE_PER_RUN = 4;
const CRON_EVIDENCE_DUE_MS = 50 * 60 * 1000;
const CRON_CLOSES_STALE_MS = 20 * 3600 * 1000;
const CRON_COOLDOWN_MS = 15 * 60 * 1000;
const CRON_LEASE_MS = 4 * 60 * 1000;
const CRON_TIME_BUDGET_MS = 100 * 1000;

/* Cron auth (v7.1). Two accepted proofs, either is enough:
   (a) exact match with the injected SUPABASE_SERVICE_ROLE_KEY (original v7
       path, kept for back-compat), or
   (b) a bearer JWT whose payload says role=service_role for THIS project
       (ref matching the SUPABASE_URL host).
   Path (b) exists because under Supabase's new API-key system the injected
   legacy value no longer string-matches the dashboard legacy service_role
   key stored in Vault, so exact match alone 401s a correct key.
   Decoding the payload without checking the signature is safe here ONLY
   because the function is deployed with platform JWT verification enabled
   (verify_jwt default on; the deploy workflow does not disable it):
   Supabase validates the bearer signature before this handler runs, so a
   forged payload never reaches this code. If verify_jwt is ever turned
   off for market-data, path (b) must be removed. User/anon roles, other
   projects' refs and malformed tokens are rejected. */
function cronProjectRef(supabaseUrl) {
  const m = /^https?:\/\/([a-z0-9-]+)\.supabase\.co(?:[/:?#]|$)/i.exec(String(supabaseUrl || "").trim());
  return m ? m[1].toLowerCase() : "";
}
function cronJwtPayload(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const payload = JSON.parse(atob(b64));
    return payload && typeof payload === "object" ? payload : null;
  } catch (_) {
    return null;
  }
}
function cronAuthOk(authHeader, serviceKey, supabaseUrl) {
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader || "").trim());
  if (!match) return false;
  const presented = match[1].trim();
  const key = String(serviceKey || "");
  if (key) {
    let diff = presented.length ^ key.length;
    const n = Math.max(presented.length, key.length);
    for (let i = 0; i < n; i++) {
      diff |= (presented.charCodeAt(i % presented.length) || 0) ^ (key.charCodeAt(i % key.length) || 0);
    }
    if (diff === 0) return true;
  }
  const ref = cronProjectRef(supabaseUrl);
  if (!ref) return false;
  const payload = cronJwtPayload(presented);
  return !!payload && payload.role === "service_role" &&
    String(payload.ref || "").toLowerCase() === ref;
}
/* SUPABASE_SECRET_KEYS is a JSON object keyed by key name (new API-key
   system); the dashboard-created key is named "default". */
function cronSecretKeyFromJson(raw) {
  try {
    const parsed = JSON.parse(String(raw || ""));
    if (!parsed || typeof parsed !== "object") return "";
    if (typeof parsed.default === "string" && parsed.default) return parsed.default;
    const values = Object.keys(parsed).map((k) => parsed[k])
      .filter((v) => typeof v === "string" && v.indexOf("sb_secret_") === 0);
    return values.length ? values[0] : "";
  } catch (_) {
    return "";
  }
}
/* REST headers for the cron job's own DB calls. Prefer the new secret key
   when injected: Supabase docs say secret keys go on the apikey header
   only, never Authorization: Bearer (they are not JWTs and Bearer parsing
   rejects them). Legacy service_role JWT keeps the old apikey+Bearer pair.
   This also sidesteps the injected-legacy mismatch that broke cron auth:
   if the injected legacy value differs from the dashboard key, REST with
   it could fail the same way. */
function cronRestHeaders(env) {
  const headers = { Accept: "application/json" };
  if (env && env.secretKey) {
    headers.apikey = env.secretKey;
  } else {
    headers.apikey = env.serviceKey;
    headers.Authorization = "Bearer " + env.serviceKey;
  }
  return headers;
}

function cronCleanTicker(value) {
  const t = String(value || "").toUpperCase().trim();
  return /^[A-Z0-9]{2,12}$/.test(t) ? t : "";
}
function cronCleanCoinId(value) {
  const id = String(value || "").toLowerCase().trim();
  return /^[a-z0-9-]{2,60}$/.test(id) ? id : "";
}
function cronCleanVs(value) {
  const vs = String(value || "gbp").toLowerCase();
  return /^(gbp|usd|eur)$/.test(vs) ? vs : "gbp";
}

/* Pure: union every server-visible coin source into per-user universes.
   Priority: 0 open trade, 1 watching plan, 2 favourite, 3 saved/other. */
function cronCoinUniverse(input) {
  const src = input || {};
  const users = {};
  function user(id) {
    if (!id) return null;
    if (!users[id]) users[id] = { userId: id, coins: {} };
    return users[id];
  }
  function add(userId, ticker, coinId, vs, priority) {
    const u = user(userId), t = cronCleanTicker(ticker);
    if (!u || !t) return;
    const id = cronCleanCoinId(coinId) || CRON_CATALOG_IDS[t] || "";
    if (!id) return;
    const existing = u.coins[t];
    if (!existing) {
      u.coins[t] = { ticker: t, id: id, vs: cronCleanVs(vs), priority: priority };
    } else {
      if (priority < existing.priority) existing.priority = priority;
      if (coinId && cronCleanCoinId(coinId)) existing.id = cronCleanCoinId(coinId);
    }
  }
  (src.settingsRows || []).forEach((row) => {
    const settings = (row && row.settings) || {};
    const vs = settings.vsCurrency || "gbp";
    const custom = {};
    (Array.isArray(settings.customCoins) ? settings.customCoins : []).forEach((c) => {
      if (c && c.ticker) custom[cronCleanTicker(c.ticker)] = c;
    });
    (Array.isArray(settings.coinLibrary) ? settings.coinLibrary : []).forEach((t) => {
      const c = custom[cronCleanTicker(t)] || {};
      add(row.user_id, t, c.id || c.coinId, c.vs || vs, 3);
    });
    (Array.isArray(settings.watchlist) ? settings.watchlist : []).forEach((t) => {
      const c = custom[cronCleanTicker(t)] || {};
      add(row.user_id, t, c.id || c.coinId, c.vs || vs, 2);
    });
    Object.keys(custom).forEach((t) => add(row.user_id, t, custom[t].id || custom[t].coinId, custom[t].vs || vs, 3));
    if (settings.coinTicker) add(row.user_id, settings.coinTicker, settings.coinId, vs, 3);
  });
  (src.coinRows || []).forEach((row) => {
    if (!row || row.is_archived) return;
    add(row.user_id, row.ticker, row.coin_id, row.vs_currency, row.is_favourite ? 2 : 3);
  });
  (src.planRows || []).forEach((row) => {
    if (!row) return;
    const status = String(row.status || "WATCHING").toUpperCase();
    if (["CONVERTED", "CLOSED", "DONE", "CANCELLED", "CANCELED"].indexOf(status) >= 0) return;
    add(row.user_id, row.coin, row.coin_id, row.vs_currency, 1);
  });
  (src.tradeRows || []).forEach((row) => {
    if (!row || row.exit_price != null) return;
    add(row.user_id, row.coin, row.coin_id, row.vs_currency, 0);
  });
  return Object.keys(users).sort().slice(0, CRON_MAX_USERS).map((id) => {
    const coins = Object.keys(users[id].coins).map((t) => users[id].coins[t])
      .sort((a, b) => a.priority - b.priority || a.ticker.localeCompare(b.ticker))
      .slice(0, CRON_MAX_COINS_PER_USER);
    return { userId: id, coins: coins };
  }).filter((u) => u.coins.length);
}

/* Pure: evidence rotation. Due coins (missing or older than the due window)
   go first by priority then age; otherwise oldest first, so priority coins
   cannot starve the rest. Coins inside their retry wait are skipped. */
function cronSelectEvidence(candidates, nowMs, limit) {
  const now = Number(nowMs) || Date.now();
  const ready = (candidates || []).filter((c) => {
    const retry = c && c.nextRetryAt ? Date.parse(c.nextRetryAt) : NaN;
    return !(isFinite(retry) && retry > now);
  });
  function evidenceMs(c) {
    const at = c && c.evidenceAt ? Date.parse(c.evidenceAt) : NaN;
    const ev = isFinite(at) ? at : 0;
    /* CLIMATE-FILLS-1: a coin whose climate context was never backfilled
       (or is older than its evidence) is due even if evidence is fresh,
       so the rotation fills Climate in the background. A context that
       was fetched and honestly came back empty still stamps retrievedAt,
       so legitimately-unavailable coins do not loop forever. */
    if (c && Object.prototype.hasOwnProperty.call(c, "climateAt")) {
      const cat = c.climateAt ? Date.parse(c.climateAt) : NaN;
      return Math.min(ev, isFinite(cat) ? cat : 0);
    }
    return ev;
  }
  function due(c) { return evidenceMs(c) === 0 || now - evidenceMs(c) >= CRON_EVIDENCE_DUE_MS; }
  ready.sort((a, b) => {
    const da = due(a) ? 0 : 1, db = due(b) ? 0 : 1;
    if (da !== db) return da - db;
    if (da === 0 && a.priority !== b.priority) return a.priority - b.priority;
    if (evidenceMs(a) !== evidenceMs(b)) return evidenceMs(a) - evidenceMs(b);
    if (a.priority !== b.priority) return a.priority - b.priority;
    return String(a.ticker).localeCompare(String(b.ticker));
  });
  return ready.slice(0, Math.max(0, Number(limit) || CRON_EVIDENCE_PER_RUN));
}

/* Pure: persisted provider cooldown decision. */
function cronCooldownDecision(state, nowMs, rateLimited) {
  const now = Number(nowMs) || Date.now();
  const until = state && state.cooldown_until ? Date.parse(state.cooldown_until) : NaN;
  if (rateLimited) return { cooling: true, cooldownUntil: new Date(now + CRON_COOLDOWN_MS).toISOString() };
  if (isFinite(until) && until > now) return { cooling: true, cooldownUntil: new Date(until).toISOString() };
  return { cooling: false, cooldownUntil: null };
}

function cronEnv() {
  return {
    url: String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, ""),
    serviceKey: String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""),
    secretKey: cronSecretKeyFromJson(Deno.env.get("SUPABASE_SECRET_KEYS")),
  };
}

async function sbRest(env, path, options) {
  const opts = options || {};
  const headers = cronRestHeaders(env);
  if (opts.body) headers["Content-Type"] = "application/json";
  if (opts.prefer) headers.Prefer = opts.prefer;
  const res = await fetch(env.url + "/rest/v1" + path, {
    method: opts.method || "GET",
    headers: headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
  if (!res.ok) {
    const detail = body && (body.message || body.error || body.hint) ? String(body.message || body.error || body.hint) : String(text || "").slice(0, 160);
    const err = new Error("Supabase REST " + res.status + " " + path.split("?")[0] + ": " + detail);
    err.status = res.status;
    throw err;
  }
  return body;
}

function cronIsMissingTable(err) {
  const msg = String((err && err.message) || err || "");
  return /market_snapshots|market_refresh_state|PGRST205|schema cache|does not exist/i.test(msg) && /404|PGRST205|does not exist|schema cache/i.test(msg);
}

async function cronClaimLease(env, token) {
  const nowIso = new Date().toISOString();
  const untilIso = new Date(Date.now() + CRON_LEASE_MS).toISOString();
  const filter = "id=eq.1&or=" + encodeURIComponent("(lease_until.is.null,lease_until.lt." + nowIso + ")");
  const rows = await sbRest(env, "/market_refresh_state?" + filter, {
    method: "PATCH",
    prefer: "return=representation",
    body: { lease_until: untilIso, lease_token: token, last_run_at: nowIso, last_status: "running" },
  });
  return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
}

async function cronFinishLease(env, token, status, summary, cooldownUntil) {
  try {
    await sbRest(env, "/market_refresh_state?id=eq.1&lease_token=" + encodeURIComponent("eq." + token), {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        lease_until: null,
        lease_token: null,
        cooldown_until: cooldownUntil || null,
        last_status: status,
        last_summary: summary || {},
      },
    });
  } catch (err) {
    console.warn("cronRefreshV1 lease release failed: " + err.message);
  }
}

async function cronRefreshV1() {
  const started = Date.now();
  const env = cronEnv();
  if (!env.url || (!env.serviceKey && !env.secretKey)) {
    return { status: 503, summary: { ok: false, error: "SUPABASE_URL / service key not injected into the function." } };
  }
  const token = crypto.randomUUID();
  let claimed = null;
  try {
    claimed = await cronClaimLease(env, token);
  } catch (err) {
    if (cronIsMissingTable(err)) {
      return { status: 503, summary: { ok: false, error: "Server-cache tables missing; apply the v7 migration first.", detail: err.message } };
    }
    throw err;
  }
  if (!claimed) {
    return { status: 200, summary: { ok: true, skipped: "overlap", at: new Date().toISOString() } };
  }
  const summary = { ok: true, users: 0, coins: 0, quotesUpdated: 0, quotesMissing: 0, evidenceUpdated: 0, evidenceFailed: 0, at: new Date().toISOString() };
  let cooldownUntil = null;
  try {
    const cooldown = cronCooldownDecision(claimed, Date.now(), false);
    if (cooldown.cooling) {
      summary.skipped = "provider-cooldown";
      summary.cooldownUntil = cooldown.cooldownUntil;
      await cronFinishLease(env, token, "cooldown", summary, cooldown.cooldownUntil);
      return { status: 200, summary: summary };
    }
    const reads = await Promise.all([
      sbRest(env, "/user_settings?select=user_id,settings&order=updated_at.desc&limit=" + CRON_MAX_USERS),
      sbRest(env, "/coin_library?select=user_id,ticker,coin_id,vs_currency,is_favourite,is_archived&limit=5000"),
      sbRest(env, "/journal_trades?select=user_id,coin,exit_price&exit_price=is.null&limit=1000"),
      sbRest(env, "/saved_plans?select=user_id,coin,coin_id,vs_currency,status&limit=1000"),
      sbRest(env, "/market_snapshots?select=user_id,ticker,coin_id,quote_at,evidence_at,hourly_bar_at,status,next_retry_at,closes_at:evidence->>closesAt,closes:evidence->closes,daily_meta:evidence->dailyMeta,climate_at:evidence->climateCtx->>retrievedAt&limit=5000"),
    ]);
    const universe = cronCoinUniverse({
      settingsRows: reads[0] || [], coinRows: reads[1] || [],
      tradeRows: reads[2] || [], planRows: reads[3] || [],
    });
    const snapshots = {};
    (reads[4] || []).forEach((row) => { snapshots[row.user_id + "|" + row.ticker] = row; });
    summary.users = universe.length;
    summary.coins = universe.reduce((n, u) => n + u.coins.length, 0);
    if (!summary.coins) {
      await cronFinishLease(env, token, "empty", summary, null);
      return { status: 200, summary: summary };
    }

    /* Batch prices: dedupe identical coins across users, one call per 50. */
    const wantedByKey = {};
    universe.forEach((u) => u.coins.forEach((c) => { wantedByKey[c.vs + "|" + c.id] = c; }));
    const byVs = {};
    Object.keys(wantedByKey).forEach((k) => {
      const c = wantedByKey[k];
      if (!byVs[c.vs]) byVs[c.vs] = [];
      byVs[c.vs].push({ id: c.id, ticker: c.ticker });
    });
    const quoteByKey = {};
    for (const vs of Object.keys(byVs)) {
      const result = await batchQuotesV1(byVs[vs], vs);
      (result.quotes || []).forEach((q) => { quoteByKey[vs + "|" + q.id] = Object.assign({}, q, { vs: vs, at: result.at }); });
    }
    const quoteRows = [], missingRows = [];
    universe.forEach((u) => u.coins.forEach((c) => {
      const q = quoteByKey[c.vs + "|" + c.id];
      if (q) {
        quoteRows.push({
          user_id: u.userId, ticker: c.ticker, coin_id: c.id,
          quote: { price: q.price, high24h: q.high24h, low24h: q.low24h, change24h: q.change24h, change7d: q.change7d, change14d: q.change14d, change30d: q.change30d, source: q.source, vs: c.vs },
          quote_at: q.at, status: "ok", error: null, next_retry_at: null,
        });
      } else {
        missingRows.push({
          user_id: u.userId, ticker: c.ticker, coin_id: c.id,
          status: "quote_missing", error: "Batch quote missing for " + c.id,
          next_retry_at: new Date(Date.now() + CRON_COOLDOWN_MS).toISOString(),
        });
      }
    }));
    if (quoteRows.length) {
      await sbRest(env, "/market_snapshots?on_conflict=user_id,ticker", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: quoteRows,
      });
    }
    if (missingRows.length) {
      await sbRest(env, "/market_snapshots?on_conflict=user_id,ticker", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: missingRows,
      });
    }
    summary.quotesUpdated = quoteRows.length;
    summary.quotesMissing = missingRows.length;

    /* Evidence slice: hourly pack, daily closes only when stale/missing. */
    const candidates = [];
    universe.forEach((u) => u.coins.forEach((c) => {
      const snap = snapshots[u.userId + "|" + c.ticker] || {};
      candidates.push({
        userId: u.userId, ticker: c.ticker, id: c.id, vs: c.vs, priority: c.priority,
        evidenceAt: snap.evidence_at || null, nextRetryAt: snap.next_retry_at || null,
        closesAt: snap.closes_at || null, climateAt: snap.climate_at || null, previousCloses: Array.isArray(snap.closes) ? snap.closes : null, previousDailyMeta: snap.daily_meta || null,
      });
    }));
    const slice = cronSelectEvidence(candidates, Date.now(), CRON_EVIDENCE_PER_RUN);
    for (const c of slice) {
      if (Date.now() - started > CRON_TIME_BUDGET_MS) { summary.evidenceSkipped = (summary.evidenceSkipped || 0) + 1; continue; }
      const closesAtMs = c.closesAt ? Date.parse(c.closesAt) : NaN;
      const needCloses = !isFinite(closesAtMs) || Date.now() - closesAtMs >= CRON_CLOSES_STALE_MS;
      try {
        const settled = await Promise.allSettled([
          fetchHourlyPack(c.id, c.vs, c.ticker, true),
          needCloses ? fetchDailyCloses(c.id, c.vs, c.ticker) : Promise.resolve(null),
          cpClimateCtx_(c.id, c.vs, c.ticker), /* CLIMATE-FILLS-1: backfill Climate with evidence */
        ]);
        if (settled[0].status === "rejected") throw settled[0].reason;
        const pack = settled[0].value;
        if (!pack || !Array.isArray(pack.closes) || pack.closes.length < 15 || !pack.feed || pack.feed.status === "UNAVAILABLE") {
          throw new Error("Hourly evidence unavailable for " + c.ticker);
        }
        let closes = c.previousCloses || null, closesAt = c.closesAt || null, dailyMeta = c.previousDailyMeta || null;
        if (needCloses) {
          if (settled[1].status === "rejected") throw settled[1].reason;
          closes = settled[1].value && settled[1].value.closes;
          dailyMeta = settled[1].value || null;
          if (!Array.isArray(closes) || closes.length < 14) throw new Error("Daily closes unavailable for " + c.ticker);
          closesAt = new Date().toISOString();
        }
        const evidence = {
          version: 1,
          closes: closes, closesAt: closesAt, dailyMeta: dailyMeta,
          hourly: (pack.closes || []).slice(-216),
          hourlyVolumes: (pack.volumes || []).slice(-168),
          hourlyAts: (pack.ats || []).slice(-216),
          hourlyOhlc: (pack.ohlc || []).slice(-168),
          atrHourly: Number(pack.atrHourly) || 0,
          atrDataVersion: 2,
          hourTrendSupport: pack.trendSupport || null,
          hourlyFeed: pack.feed || null,
          swing4h: pack.swing4h || null,
          source: (pack.feed && pack.feed.source) || "Server cache",
          climateCtx: settled[2] && settled[2].status === "fulfilled" ? settled[2].value : null,
        };
        if (evidence.climateCtx && (evidence.climateCtx.volatility || evidence.climateCtx.backdrop || evidence.climateCtx.positioning)) {
          summary.climateUpdated = (summary.climateUpdated || 0) + 1;
        }
        await sbRest(env, "/market_snapshots?on_conflict=user_id,ticker", {
          method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
          body: [{
            user_id: c.userId, ticker: c.ticker, coin_id: c.id,
            evidence: evidence, evidence_at: new Date().toISOString(),
            hourly_bar_at: evidence.hourlyAts.length ? evidence.hourlyAts[evidence.hourlyAts.length - 1] : null,
            status: "ok", error: null, next_retry_at: null,
          }],
        });
        summary.evidenceUpdated++;
      } catch (err) {
        summary.evidenceFailed++;
        const rateLimited = isRateLimitErr_(err);
        try {
          await sbRest(env, "/market_snapshots?on_conflict=user_id,ticker", {
            method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
            body: [{
              user_id: c.userId, ticker: c.ticker, coin_id: c.id,
              status: rateLimited ? "rate_limited" : "evidence_failed",
              error: String((err && err.message) || err).slice(0, 300),
              next_retry_at: new Date(Date.now() + CRON_COOLDOWN_MS).toISOString(),
            }],
          });
        } catch (_) { /* status write is best effort; summary still reports */ }
        if (rateLimited) {
          cooldownUntil = cronCooldownDecision(null, Date.now(), true).cooldownUntil;
          summary.cooldownUntil = cooldownUntil;
          break;
        }
      }
    }
    summary.durationMs = Date.now() - started;
    await cronFinishLease(env, token, cooldownUntil ? "cooldown" : "ok", summary, cooldownUntil);
    return { status: 200, summary: summary };
  } catch (err) {
    if (isRateLimitErr_(err)) {
      cooldownUntil = cronCooldownDecision(null, Date.now(), true).cooldownUntil;
      summary.ok = false;
      summary.error = "Provider rate limit; cooling down.";
      summary.cooldownUntil = cooldownUntil;
      await cronFinishLease(env, token, "cooldown", summary, cooldownUntil);
      return { status: 200, summary: summary };
    }
    summary.ok = false;
    summary.error = String((err && err.message) || err).slice(0, 300);
    await cronFinishLease(env, token, "failed", summary, null);
    if (cronIsMissingTable(err)) {
      return { status: 503, summary: { ok: false, error: "Server-cache tables missing; apply the v7 migration first.", detail: summary.error } };
    }
    return { status: 500, summary: summary };
  }
}

async function dispatchMarket(operation, args) {
  if (operation === "searchCoins") {
    const query = cleanText(Array.isArray(args) ? args[0] : "", "", 80);
    if (query.length < 1) return [];
    return searchCoins(query);
  }
  if (operation === "batchQuotesV1") return batchQuotesV1(Array.isArray(args) ? args[0] : [], Array.isArray(args) ? args[1] : "gbp");
  const normalized = validateMarketArgs(args);
  if (operation === "peekLive") return peekLive(...normalized);
  if (operation === "fetchLive") return fetchLive(...normalized);
  throw new Error("Unsupported market-data operation.");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return jsonResponse({ ok: true });
  if (request.method !== "POST") return jsonResponse({ error: "POST required." }, 405);
  try {
    const body = await request.json();
    const operation = cleanText(body && body.operation, "", 40);
    const args = body && Array.isArray(body.args) ? body.args : [];
    if (operation === "cronRefreshV1") {
      if (!cronAuthOk(request.headers.get("authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), Deno.env.get("SUPABASE_URL"))) {
        return jsonResponse({ ok: false, error: "cronRefreshV1 requires the service role." }, 401);
      }
      const cron = await cronRefreshV1();
      return jsonResponse({ ok: cron.summary.ok !== false, result: cron.summary }, cron.status);
    }
    const result = await dispatchMarket(operation, args);
    return jsonResponse({ ok: true, result: result });
  } catch (error) {
    console.warn("market-data request failed", error);
    return jsonResponse({
      ok: false,
      error: error && error.message ? error.message : String(error),
    }, 400);
  }
});
