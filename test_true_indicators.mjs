/* TRUE-INDICATORS-1 (v9): fixture-verified indicator maths + missing=WAIT. */
import fs from 'node:fs';
let pass=0,fail=0;const check=(c,m)=>{(c?pass++:fail++);console.log((c?'PASS ':'FAIL ')+m);};
const app=fs.readFileSync('apps-script/JavaScript.html','utf8');
const fn=fs.readFileSync('supabase/functions/market-data/index.ts','utf8');
const grab=(src,name)=>src.match(new RegExp('  function '+name+'\\([\\s\\S]*?\\n  \\}'))[0];
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const wilderRsi=eval('('+grab(app,'wilderRsi').trim()+')');
const dailyEvidenceProblem=eval('('+grab(app,'dailyEvidenceProblem').trim()+')');
/* audit fixture: 46 closes falling 1/day then 14 rising 3/day -> Wilder ~84.5, old app 48.3 */
let closes=[];let v=146;for(let i=0;i<46;i++){closes.push(v);v-=1;}for(let i=0;i<14;i++){v+=3;closes.push(v);}
const r=wilderRsi(closes,14);
check(Math.abs(r-84.54)<0.6,'Wilder RSI audit fixture ~84.5 (got '+r.toFixed(2)+'), old app read 48.3');
check(wilderRsi(Array(20).fill(100),14)===50,'flat series RSI = 50, not 100');
check(wilderRsi([100,101],14)===null,'two closes -> RSI null (missing, not 100)');
check(wilderRsi(Array.from({length:20},(_,i)=>100+i),14)===100,'all gains RSI = 100');
check(app.includes('var hourRsi = wilderRsi(hourCloses, 14);'),'gate hour RSI uses Wilder');
check(app.includes('var rsi = wilderRsi(closes || [], 14);'),'gate daily RSI uses Wilder');
/* daily evidence validation */
const day=86400000,now=Date.now();
const ats=Array.from({length:20},(_,i)=>now-(20-i)*day);
const meta={ats,highs:ats.map(()=>110),source:'Yahoo daily'};
check(dailyEvidenceProblem({dailyMeta:meta},Array(20).fill(100))==='','valid daily pack passes');
check(dailyEvidenceProblem({},Array(20).fill(100))==='daily timestamps','no timestamps = missing');
check(dailyEvidenceProblem({dailyMeta:{ats:ats.map((t,i)=>now-(20-i)*3600000),highs:meta.highs}},Array(20).fill(100))==='daily spacing','hourly spacing rejected as daily');
check(dailyEvidenceProblem({dailyMeta:{ats:ats.map(t=>t-10*day),highs:meta.highs}},Array(20).fill(100))==='daily closes stale','stale daily rejected');
check(dailyEvidenceProblem({dailyMeta:{ats,highs:null}},Array(20).fill(100))==='daily highs','no daily highs = missing (Reach)');
/* gates: missing waits */
check(app.includes('Not enough data yet — missing'),'missing evidence WAIT copy in gate engine');
check(app.includes('{ name: "Hour", pass: tape.hourRsi != null && tape.hourCool'),'missing hour RSI no longer passes');
check(app.includes('evidenceMissing:'),'tape carries evidenceMissing');
/* EF daily pack */
check(fn.includes('"&days=120"')&&!fn.includes('"&days=90"'),'CoinGecko daily fallback days=120, not hourly days=90');
check(fn.includes('fetchDailyPackFromYahoo_')&&fn.includes('validateDailyPack_'),'Yahoo daily OHLC pack with spacing validation');
check(fn.includes('dailyMeta: dailyMeta'),'payload carries dailyMeta alongside closes array (old frontend compatible)');
check(fn.includes('daily_meta:evidence->dailyMeta'),'cron carries dailyMeta in snapshots');
/* Wilder ATR fixture via EF source */
const atrSrc=fn.match(/function atrFromBars_\(bars\) \{[\s\S]*?\n\}/)[0];
const atrFromBars_=eval('('+atrSrc+')');
let bars=[];for(let i=0;i<30;i++)bars.push({h:101,l:99,c:100});
check(Math.abs(atrFromBars_(bars)-2)<1e-9,'ATR flat TR=2 -> 2');
bars=[];for(let i=0;i<15;i++)bars.push({h:101,l:99,c:100});for(let i=0;i<15;i++)bars.push({h:110,l:90,c:100});
const atr=atrFromBars_(bars);
check(atr>2&&atr<20,'Wilder ATR expands gradually, not simple-mean jump (got '+atr.toFixed(3)+')');
check(app.includes('a4=(a4*13+tr[ti])/14'),'4h ATR Wilder in swing plan');
/* volume median + MACD */
check(app.includes('var sorted = prior.slice().sort'),'volume chip uses median baseline');
check(app.includes('priorV[9]+priorV[10]'),'Scout VOL uses median baseline');
check(app.includes('if(n>=50){')&&app.includes("'/50'"),'MACD requires 50 4h bars, honest warming label');
check(app.includes('meta.highs.slice(-16)'),'Reach uses last 16 daily highs');
check(!app.includes('padded.unshift'),'closes no longer padded with fabricated values');
console.log(pass+' passed, '+fail+' failed');process.exit(fail?1:0);
