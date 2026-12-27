/* CONNECTED-1 (v11): Scout + Market one coin, two views.
   Fixture tests extract the real functions; string checks pin the wiring. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const css=fs.readFileSync('apps-script/Styles.html','utf8');
const runtime=fs.readFileSync('dev/supabase_runtime.js','utf8');
const grab=(name)=>app.match(new RegExp('  function '+name+'\\([\\s\\S]*?\\n  \\}'))[0];

/* --- stubs for extracted functions --- */
const ageLabel=(ms)=>ms<5000?'just now':Math.round(ms/60000)+'m ago';
const esc=(s)=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const priceGbp=(n)=>'£'+Number(n).toFixed(2);
const num=(n,d)=>Number(n).toFixed(d);
const connectedAgeText=eval('('+grab('connectedAgeText').trim()+')');
const connectedManual=eval('('+grab('connectedManual').trim()+')');
const connectedHasClimateCtx=eval('('+grab('connectedHasClimateCtx').trim()+')');
const connectedClimateStatus=eval('('+grab('connectedClimateStatus').trim()+')');

/* --- ages honest --- */
const now=Date.parse('2026-12-27T09:00:00Z');
check(connectedAgeText(null,now)==='age unavailable','missing age = age unavailable, never invented');
check(connectedAgeText('not-a-date',now)==='age unavailable','invalid age = age unavailable');
check(connectedAgeText('2026-12-27T08:55:00Z',now)==='5m ago','real age labelled');
check(connectedAgeText('2026-12-27T10:00:00Z',now)==='age unavailable','future age not shown as fresh');

/* --- one Climate meaning --- */
check(connectedClimateStatus({usable:true,hasClimateCtx:false,supportive:true}).status==='Unavailable',
  'no climateCtx = Climate Unavailable, never invented');
check(connectedClimateStatus({usable:false,hasClimateCtx:true,supportive:true}).status==='Unavailable',
  'stale/sample evidence = Climate Unavailable');
check(connectedClimateStatus({usable:true,hasClimateCtx:true,supportive:true}).status==='SUPPORTIVE','supportive = SUPPORTIVE');
check(connectedClimateStatus({usable:true,hasClimateCtx:true,pressured:true,supportive:true}).status==='FRAGILE','pressured = FRAGILE');
check(connectedClimateStatus({usable:true,hasClimateCtx:true}).status==='BALANCED','readable mixed = BALANCED');
check(connectedHasClimateCtx({climateCtx:{retrievedAt:'2026-12-27T08:00:00Z'}})===true,'climateCtx with retrievedAt counts');
check(connectedHasClimateCtx({climateCtx:{}})===false,'climateCtx without retrievedAt does not count');
check(app.includes('connectedClimateStatus({usable:usable,hasClimateCtx:connectedHasClimateCtx(state.market)'),
  'Market Climate uses the same status function as Scout');
check(app.includes('" · Scout bias " + cl.bias'),'Scout LOOK/WAIT renamed Scout bias (toast)');
check(app.includes('Scout bias inputs (Timing gate read)'),'Scout position title renamed, no second climate');
check(!app.includes("Timing gate\\'s climate read"),'old Scout climate wording gone');

/* --- truth line identical both tabs from same state --- */
const iso=(mins)=>new Date(Date.now()-mins*60000).toISOString();
const book={market:{price:123.45,change24h:-1.5,lastFetchedAt:iso(4),evidenceAt:iso(4),
  source:'CoinGecko',climateCtx:{retrievedAt:iso(9)}},closes:[],hourly:[],hourlyAts:[],hourlyVolumes:[],sizer:{}};
const state={settings:{coinTicker:'SOL'},market:book.market,books:{SOL:book}};
const triageBook=(t)=>t===state.settings.coinTicker?{market:state.market,closes:[],hourly:[],hourlyAts:[],hourlyVolumes:[],sizer:{}}:state.books[t];
const cdFrame=()=>({}); const cdMaster=()=>'WAIT';
const scoutReadiness=()=>({verdict:'WAIT'}); const pairByTicker=(t)=>({ticker:t});
const connectedClimateForBook=()=>({status:'BALANCED',tone:'mid'});
const scoutClimateFromBook=()=>({bias:'LOOK'});
const effectiveQuoteIso=(m)=>m.lastFetchedAt||m.quoteAt||null;
const connectedTruth=eval('('+grab('connectedTruth').trim()+')');
const connectedTruthHtml=eval('('+grab('connectedTruthHtml').trim()+')');
const connectedManualBannerHtml=eval('('+grab('connectedManualBannerHtml').trim()+')');
const scoutHtml=connectedTruthHtml('SOL','scout');
const marketHtml=connectedTruthHtml('SOL','market');
const stripNav=(h)=>h.replace(/<button[^>]*connected-nav[\s\S]*?<\/button>/,'');
check(stripNav(scoutHtml)===stripNav(marketHtml),'truth line identical values Scout vs Market (only nav button differs)');
check(scoutHtml.includes('SOL')&&scoutHtml.includes('£123.45')&&scoutHtml.includes('-1.50% 24h'),'truth: coin, price, 24h');
check(scoutHtml.includes('WAIT')&&scoutHtml.includes('Climate <b class="ct-climate ct-mid">BALANCED</b>'),'truth: verdict + Climate');
check(scoutHtml.includes('Scout bias LOOK'),'truth: Scout bias labelled separately from Climate');
check(/Quote \d+m ago · Evidence \d+m ago · Climate \d+m ago · CoinGecko/.test(scoutHtml),'truth: Quote/Evidence/Climate ages + source');
check(scoutHtml.includes('Open Market ›')&&marketHtml.includes('← Scout row'),'navigation both ways labelled');

/* missing values honest */
book.market.change24h=null;
check(connectedTruthHtml('SOL','scout').includes('24h Unavailable'),'missing 24h = Unavailable, never 0%');
book.market.change24h=-1.5; delete book.market.climateCtx;
const noCtx=connectedTruth('SOL');
check(noCtx.climateAge==='age unavailable','missing climate age shown honestly');
book.market.climateCtx={retrievedAt:iso(9)};

/* --- manual override both tabs + stash/clear --- */
check(connectedManual({manualAt:iso(1)})===true&&connectedManual({source:'Manual override'})===true
  &&connectedManual({source:'CoinGecko'})===false,'manual detection');
check(connectedManualBannerHtml('SOL')==='','no banner when fetched');
book.market.manualAt=iso(1); book.market.source='Manual override';
check(connectedManualBannerHtml('SOL').includes('Manual override on SOL')
  &&connectedManualBannerHtml('SOL').includes('Reset to fetched values (Fetch)'),'manual banner + Fetch reset');
check(connectedTruthHtml('SOL','scout').includes('Manual override')
  &&connectedTruthHtml('SOL','market').includes('Manual override'),'manual flagged in both tabs truth line');
delete book.market.manualAt; book.market.source='CoinGecko';
check(app.includes('delete book.market.manualAt;'),'fetch/peek write clears manual flag');
check(app.includes('delete m.manualAt; /* CONNECTED-1'),'snapshot evidence clears manual flag');
check(app.includes('stashActiveBook();\n    if (!state.books) state.books = defaultBooks();'),
  'applyPair stashes active book (manual override survives coin switch)');
check(app.includes('state.market.manualAt = new Date().toISOString(); state.market.source = "Manual override";'),
  'manual edit still stamps override');

/* --- one write path, refresh anywhere --- */
check(app.includes('applyPeekToBook(want, payload, "CoinGecko", gen)'),'Market Fetch writes through applyPeekToBook');
check(app.includes('applyPeekToBook(want, live, null, peekMeta.gen);'),'Scout peek/inspector writes through applyPeekToBook');
check(app.includes('if (live && live.market && live.market.climateCtx) book.market.climateCtx = live.market.climateCtx;'),
  'climateCtx travels with the shared write');
check(app.includes("connectedHost.innerHTML=connectedTruthHtml(state.settings.coinTicker,'scout')"),
  'Scout truth host refreshed on triageUpdate');
check(app.includes("connectedTruthHtml(state.settings.coinTicker,'market')+autoFetchStatusHtml(state.settings.coinTicker)+connectedManualBannerHtml(state.settings.coinTicker)+cdDecision(f)"),
  'Market truth line + manual banner before verdict');
check((app.match(/id=\\"connected-truth-host\\"/g)||[]).length>=1||app.includes('connected-truth-host'),
  'Scout truth host present');
check(app.includes('connectedExpandedHtml(r)'),'expanded row/inspector shows truth + Climate + Open Market');

/* --- navigation targets --- */
check(app.includes('action === "connected-open-market"')&&app.includes('page = "market"'),'Scout Open Market handler');
check(app.includes('action === "connected-scout-row"')&&app.includes('scoutJumpToCoin(jumpTicker)'),
  'Market Scout row handler jumps to highlighted row');
check(app.includes('action === "connected-fetch-reset"'),'Fetch reset handler both tabs');
check(app.includes('function cdHeader(f){return')&&app.includes('coinSwitch(f)'),
  'Market coin switcher present (same switcher, both tabs follow applyPair)');

/* --- preserved rules + version --- */
check(app.includes('missing change = unavailable, never 0%'),'v10 missing-never-0 preserved');
check(app.includes('heuristic score')&&app.includes('context only'),'heuristic context-only preserved');
check(css.includes('.connected-truth{')&&css.includes('.connected-manual{'),'connected CSS inside style');
check(runtime.includes("window.CJ_VERSION = 'v25 · 27 Dec 2026'"),'version v11');
check(app.includes('Connected: Scout + Market (v11)'),'Updates entry v11');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
