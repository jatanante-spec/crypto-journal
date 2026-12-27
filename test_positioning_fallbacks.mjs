import fs from 'node:fs';
let pass=0,fail=0; const check=(c,m)=>{ if(c)pass++; else {fail++; console.log('FAIL',m);} };
const edge=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const js=fs.readFileSync('apps-script/JavaScript.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
check(runtime.includes("window.CJ_VERSION = 'v21 · 27 Dec 2026'"),'version v21');
check(js.includes('Positioning fallbacks (v21)'),'updates entry');
// split calls: no Promise.all over positioning providers' parts
const posSrc=edge.slice(edge.indexOf('function cpFundingStats_'),edge.indexOf('/** Small summary'));
check(!posSrc.includes('await Promise.all(['),'no all-or-nothing Promise.all in positioning');
check((posSrc.match(/Promise\.allSettled/g)||[]).length>=3,'each provider settles parts separately');
check(edge.includes('cpPositioning_(sym)'),'climate ctx uses fallback chain');
check(posSrc.includes('["OKX", cpOkxPositioning_], ["Bybit", cpBybitPositioning_], ["Binance", cpBinancePositioning_]'),'chain OKX>Bybit>Binance');
// client accepts all three sources, prose/cells source-labelled
check(js.includes('/^(OKX|Bybit|Binance) /'),'repairPositioning accepts providers');
check(js.includes('OKX first, then Bybit, then Binance'),'funding cell names chain');
check(!js.includes("perpetual market on OKX, not your"),'climate prose not OKX-hardcoded');
// behaviour fixtures with stubbed cpJson_
const hourAgo=Date.now()-2*3600000;
const hist=Array.from({length:30},(_,i)=>({v:0.01,t:Date.now()-(30-i)*8*3600000}));
let mode='okx-oi-fails';
const cpJson_=async(url)=>{
  if(mode==='okx-oi-fails'){
    if(url.includes('okx.com')&&url.includes('funding-rate?'))return{code:'0',data:[{instId:'OCEAN-USDT-SWAP',fundingRate:'0.0002',fundingTime:String(Date.now()-3600000),nextFundingTime:String(Date.now()+7*3600000),ts:String(Date.now())}]};
    if(url.includes('funding-rate-history'))return{code:'0',data:hist.map(h=>({realizedRate:String(h.v/100),fundingTime:String(h.t)}))};
    throw new Error('provider 500');
  }
  if(mode==='bybit'){
    if(url.includes('okx.com'))throw new Error('okx 404');
    if(url.includes('bybit.com')&&url.includes('tickers'))return{retCode:0,result:{list:[{symbol:'OCEANUSDT',fundingRate:'-0.0001',openInterestValue:'12345678'}]}};
    if(url.includes('funding/history'))return{retCode:0,result:{list:hist.map(h=>({fundingRate:String(h.v/100),fundingRateTimestamp:String(h.t)}))}};
    if(url.includes('open-interest'))return{retCode:0,result:{list:[{timestamp:String(Date.now()-86400000),openInterest:'100'},{timestamp:String(Date.now()),openInterest:'110'}]}};
    if(url.includes('account-ratio'))return{retCode:0,result:{list:[{timestamp:String(hourAgo),buyRatio:'0.7',sellRatio:'0.3'}]}};
    throw new Error('bybit other');
  }
  // binance only
  if(url.includes('okx.com')||url.includes('bybit.com'))throw new Error('down');
  if(url.includes('premiumIndex'))return{symbol:'OCEANUSDT',lastFundingRate:'0.0005',time:Date.now()};
  if(url.includes('fundingRate?'))return hist.map(h=>({fundingRate:String(h.v/100),fundingTime:h.t}));
  if(url.includes('openInterestHist'))return[{timestamp:Date.now()-86400000,sumOpenInterestValue:'10000000'},{timestamp:Date.now(),sumOpenInterestValue:'9000000'}];
  if(url.includes('globalLongShort'))return[{timestamp:hourAgo,longAccount:'0.6',shortAccount:'0.4'}];
  if(url.includes('topLongShort'))return[{timestamp:hourAgo,longAccount:'0.45',shortAccount:'0.55'}];
  throw new Error('binance other');
};
const cpCached_=async(k,s,make)=>make();
const cpLsRow_=()=>null;
const isRateLimitErr_=()=>false;
const cpMsg_=e=>String(e.message||e);
const fns=eval('(() => { '+posSrc+'; return {cpPositioning_}; })()');
let p=await fns.cpPositioning_('OCEAN');
check(p.provider==='OKX'&&Math.abs(p.funding-0.02)<1e-9,'OKX funding alone survives OI/LS failure');
check(p.oiUsd===null&&p.lsCrowd===null,'failed parts stay null, not invented');
check(p.fundingN===30,'history still counted');
mode='bybit'; p=await fns.cpPositioning_('OCEAN');
check(p.provider==='Bybit'&&p.source==='Bybit OCEANUSDT','falls back to Bybit labelled');
check(Math.abs(p.funding+0.01)<1e-9&&p.oiUsd===12345678,'bybit funding + OI value');
check(Math.abs(p.oiChg24-10)<1e-9,'bybit OI 24h change from units');
check(p.lsCrowd&&Math.abs(p.lsCrowd.longPct-70)<1e-9&&p.lsTop===null,'bybit crowd LS, no invented top');
check(p.intervalH===8,'interval derived from history');
mode='binance'; p=await fns.cpPositioning_('OCEAN');
check(p.provider==='Binance'&&Math.abs(p.funding-0.05)<1e-9,'falls back to Binance labelled');
check(p.oiUsd===9000000&&Math.abs(p.oiChg24+10)<1e-9,'binance OI value + change');
check(p.lsCrowd.longPct===60&&p.lsTop.longPct===45,'binance crowd + top LS');
console.log(`positioning-fallbacks: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
