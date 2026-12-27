import fs from 'node:fs';
let pass=0,fail=0; const check=(c,m)=>{ if(c)pass++; else {fail++; console.log('FAIL',m);} };
const edge=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v25');
check(js.includes('Fetch fallbacks (v25)'),'updates entry');
// integration: chains wired in the real fetch paths
const fm=edge.slice(edge.indexOf('async function fetchMarket('),edge.indexOf('async function fetchDailyCloses'));
check(fm.includes('["Coinbase", coinbaseMarket_], ["Binance", binanceMarket_], ["Kraken", krakenMarket_]'),'market chain Coinbase>Binance>Kraken after Yahoo');
check(fm.includes('No live price for'),'short market error');
check(!edge.includes('Live fetch failed.'),'raw joined live-fetch error gone');
const fh=edge.slice(edge.indexOf('async function fetchHourlyPack'),edge.indexOf('function bpKrakenAsset_'));
check(fh.indexOf('exchangeHourlyPack_')<fh.indexOf('fetchHourlyFromCoinGecko_'),'hourly exchanges before CoinGecko price-only');
check(edge.includes('exchangeDailyPack_(symbol, currency)'),'daily closes exchange fallback');
check(edge.includes('exchangeDailyAtr_(symbol, currency)'),'ATR exchange fallback');
check(edge.includes('cg_cooldown_until'),'CoinGecko 429 cooldown');
check(!edge.includes('snippet'),'fetchJson no raw body snippet');
// behaviour fixtures
const block=edge.slice(edge.indexOf('/* FETCH-FALLBACK-1 (v25) START'),edge.indexOf('/* FETCH-FALLBACK-1 (v25) END'));
check(block.length>2000,'fallback block present');
const H=3600000,D=86400000,nowH=Math.floor(Date.now()/H)*H,nowD=Math.floor(Date.now()/D)*D;
const hourly=Array.from({length:720},(_,i)=>{const c=0.20+i*0.00001;return{t:nowH-(720-i)*H,o:c,h:c*1.01,l:c*0.99,c,v:1000+i};});
const daily=Array.from({length:61},(_,i)=>{const c=0.15+i*0.001;return{t:nowD-(61-i)*D,o:c,h:c*1.02,l:c*0.98,c,v:5000};});
let mode='coinbase';
const store=new Map();
const edgeCache={get:k=>store.get(k)||null,put:(k,v)=>store.set(k,String(v))};
const cpCoinbaseProduct_=async(ticker,cur,gran,count)=>{
  if(mode!=='coinbase')throw new Error('api.exchange.coinbase.com 404');
  return{product:'MASK-USD',bars:(gran===86400?daily:hourly).slice(-count)};
};
const cpJson_=async(url)=>{
  if(url.includes('GBP-USD/ticker'))return{price:'1.25'};
  if(url.includes('MASK-USD/ticker'))return{price:'0.2125'};
  if(url.includes('binance')&&url.includes('klines')){
    if(mode!=='binance')throw new Error('api.binance.com 404');
    const dailyK=url.includes('interval=1d');
    return (dailyK?daily:hourly).map(b=>[b.t,String(b.o),String(b.h),String(b.l),String(b.c),String(b.v)]);
  }
  if(url.includes('ticker/24hr')){
    if(mode!=='binance')throw new Error('api.binance.com 404');
    return{symbol:'MASKUSDT',lastPrice:'0.225',highPrice:'0.24',lowPrice:'0.20',priceChangePercent:'2.5'};
  }
  throw new Error('unexpected '+url);
};
const fetchJson_=async(url)=>{
  if(mode!=='kraken')throw new Error('api.kraken.com 404');
  if(url.includes('AssetPairs'))return{error:[],result:{MASKUSD:{altname:'MASKUSD',wsname:'MASK/USD',status:'online'}}};
  if(url.includes('OHLC')){
    const dailyK=url.includes('interval=1440');
    const rows=(dailyK?daily:hourly).map(b=>[b.t/1000,String(b.o),String(b.h),String(b.l),String(b.c),String(b.c),String(b.v),1]);
    rows.push([nowH/1000,'9','9','9','9','9','1',1]); // uncommitted final row
    return{error:[],result:{MASKUSD:rows,last:1}};
  }
  if(url.includes('Ticker'))return{error:[],result:{MASKUSD:{c:['0.2375','1']}}};
  throw new Error('unexpected '+url);
};
const yahooUsdPerGbp_=async()=>{throw new Error('yahoo down');};
const n_=(v,d=4)=>v==null||!isFinite(Number(v))?null:Math.round(Number(v)*10**d)/10**d;
const pctChange_=(a,b)=>a>0&&b>0?(a-b)/b*100:null;
const validateDailyPack_=p=>{if(!p.closes||p.closes.length<14)throw new Error('short');return p;};
const atrFromBars_=bars=>bars.length<15?(()=>{throw new Error('few')})():bars.slice(-14).reduce((s,b)=>s+(b.h-b.l),0)/14;
const swing4hBars_=()=>[];
const validatedHourlyTail_=p=>({closes:p.closes.slice(-216),volumes:p.volumes.slice(-168),ats:p.ats.slice(-216),bars:p.bars.slice(-168)});
const hourlyAdx_=()=>({source:'Yahoo 60m OHLC'});
const bpFeedReason_=e=>String(e.message||e);
const isRateLimitErr_=e=>/429|rate limit/i.test(String(e.message||e));
const f=eval('(() => { '+block+'; return {coinbaseMarket_,binanceMarket_,krakenMarket_,exchangeBars_,exchangeDailyPack_,exchangeDailyAtr_,exchangeHourlyPack_,shortProviderReason_}; })()');
// MASK exact case: CoinGecko 429 + Yahoo 404 already failed upstream; Coinbase answers
let m=await f.coinbaseMarket_('MASK','gbp');
check(m.source==='Coinbase MASK-USD · USD→GBP','coinbase source labelled with conversion: '+m.source);
check(Math.abs(m.price-0.17)<1e-9,'coinbase ticker price converted 0.2125/1.25=0.17');
check(m.high24h>m.low24h&&m.change24h!=null&&m.change7d!=null,'coinbase range/changes real');
check(m.rangeBasis==='rolling24h','rolling24h basis kept');
let pack=await f.exchangeDailyPack_('MASK','gbp');
check(pack.source==='Coinbase MASK-USD · USD→GBP daily'&&pack.closes.length===60&&pack.highs.length===60,'daily pack from coinbase with highs');
check(await f.exchangeDailyAtr_('MASK','gbp')>0,'daily ATR from coinbase');
let hp=await f.exchangeHourlyPack_('MASK','gbp',[]);
check(hp.provider==='Coinbase'&&hp.pack.atrHourly>0&&hp.pack.closes.length===216,'hourly pack coinbase 216h + ATR');
check(hp.pack.volumeSource.source.includes('own volume'),'hourly own volume labelled');
check(hp.pack.trendSupport.source==='Coinbase 60m OHLC','ADX source not Yahoo-hardcoded');
// Binance next
mode='binance'; store.clear();
m=await f.binanceMarket_('MASK','gbp');
check(m.source==='Binance MASKUSDT · USDT→GBP','binance source labelled: '+m.source);
check(Math.abs(m.price-0.18)<1e-9&&Math.abs(m.high24h-0.192)<1e-9&&m.change24h===2.5,'binance 24hr ticker converted');
// Kraken next, uncommitted row excluded
mode='kraken'; store.clear();
m=await f.krakenMarket_('MASK','gbp');
check(m.source==='Kraken MASK/USD · USD→GBP','kraken source labelled: '+m.source);
check(Math.abs(m.price-0.19)<1e-9,'kraken ticker converted, uncommitted 9 ignored');
// all down: short reasons, no JSON
mode='down'; store.clear();
let err=''; try{await f.exchangeBars_('MASK','gbp',3600,720,[]);}catch(e){err=e.message;}
check(err.includes('Coinbase no market')&&err.includes('Binance no market')&&err.includes('Kraken no market'),'all-down short reasons: '+err);
check(!err.includes('{')&&err.length<160,'all-down error short, no JSON');
check(f.shortProviderReason_('CoinGecko',new Error('api.coingecko.com 429 — {"status":{}}'))==='CoinGecko rate-limited','429 short reason');
check(f.shortProviderReason_('Yahoo',new Error('Yahoo had no chart for MASK-GBP (404)'))==='Yahoo no market','yahoo 404 short reason');
// client clean error: exact screenshot string
const cm=js.match(/function cleanFetchError_\(msg\) \{[\s\S]*?\n  \}/);
check(!!cm,'cleanFetchError_ present');
const clean=new Function(cm[0]+';return cleanFetchError_;')();
const raw='400: Live fetch failed. api.coingecko.com 429 — {"status":{"error_code":429,"error_message":"You\'ve exceeded the Rate Limit. Please visit https://www.coingecko.com/en/api/pricing"}} | Yahoo had no chart for MASK-GBP (query1.finance.yahoo.com 404 — {"chart":{"result":null}})';
const cleaned=clean(raw);
check(!cleaned.includes('{')&&!cleaned.includes('400:')&&cleaned.length<=180,'screenshot error cleaned: '+cleaned);
check(clean('No live price for MASK — CoinGecko rate-limited · Yahoo no market · Coinbase no market.')==='No live price for MASK — CoinGecko rate-limited · Yahoo no market · Coinbase no market.','new short error passes through');
check(js.includes('msg = cleanFetchError_(msg);'),'fetchFailed cleans every failure');
console.log(`fetch-fallbacks: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
